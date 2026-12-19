import {
  ActivityRecordInput, addDays, CalendarEventInput, CareRecordInput, CONSENT_SCOPES, ConsentInput, DateStr, ElderProfileInput, FamilyMemberInput, MaterialInput, PlaceInput, ReminderInput, ResetPin,
  EXPORT_DATASETS, SongInput, twDate, twDateTime, VisitDetail, type ExportDataset,
} from "@memo/shared";
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  auditLogs, calendarEvents, careRecords, chats, chatSummaries, consentRecords, dailyReports, deviceLogs, deviceStatus, elders, familyMembers, healthReports,
  interactionLogs, locationPoints, materials, moodLogs, notifications, occurrences, photoRecords, places, reminders, sessions, songs, sosEvents, users, visitInfos, type DayOverview,
} from "../db/schema.ts";
import { DEMO, seedDemo } from "../db/seed.ts";
import { changePassword, NewPassword } from "../services/accounts.ts";
import { familyActivity, monthActivities } from "../services/activities.ts";
import { sessionOf } from "../services/auth.ts";
import { cognitionTrend } from "../services/cognition.ts";
import { audit, hasConsent, latestConsent, setConsent } from "../services/consent.ts";
import type { Ctx } from "../services/context.ts";
import { AppError, notFound } from "../services/errors.ts";
import { exportCsv, exportFileName } from "../services/export.ts";
import { removeFile, saveUpload } from "../services/files.ts";
import { maps, mapsSpentToday, MapsUnavailable } from "../services/maps.ts";
import { notifyFamily } from "../services/notifications.ts";
import { tagMaterial } from "../services/recommend.ts";
import { buildReport, chatPoints, composeReport, reportText } from "../services/report.ts";
import { REPORT_TIME } from "../services/scheduler.ts";
import { hashSecret } from "../services/security.ts";
import { coords, homeOf, invalidatePlans } from "../services/travel.ts";
import { activeTrip, deleteLocations, loadElder, tripHistory } from "../services/trips.ts";

type WithId = { Params: { id: string } };
/** 有 id 與 elder_id 的資料表，一律用兩個欄位一起查，避免拿別人的 id 來改 */
type Owned = PgTable & { id: AnyPgColumn; elderId: AnyPgColumn };

export function familyRoutes(root: FastifyInstance, ctx: Ctx) {
  void root.register(async (app) => {
    const { db } = ctx;
    app.addHook("preHandler", async (req) => {
      const s = await sessionOf(ctx, req, "family");
      const [u] = s?.userId ? await db.select().from(users).where(eq(users.id, s.userId)) : [];
      if (!s || !u) throw new AppError(401, "請先登入", "login");
      req.elder = await loadElder(ctx, s.elderId);
      req.actor = { id: u.id, name: u.displayName, guardian: u.isLegalGuardian };
    });
    const mapsError = (err: unknown): never => {
      if (err instanceof MapsUnavailable) throw new AppError(503, `${err.message}，可以先存地址，之後再確認位置。`, `maps_${err.reason}`);
      throw err;
    };

    /** 標準的新增、修改、刪除；after 用來觸發連動 */
    function crud<I extends Record<string, unknown>>(path: string, label: string, table: Owned, schema: z.ZodType<I>, topic: string, after?: (elderId: string) => Promise<void>) {
      const mine = (id: string, elderId: string) => and(eq(table.id, id), eq(table.elderId, elderId));
      const done = async (elderId: string, actor: string, action: string, name: string) => {
        await audit(ctx, elderId, actor, action, `${label}：${name}`);
        await after?.(elderId);
        ctx.bus.changed(elderId, topic);
      };
      const nameOf = (v: Record<string, unknown>) => String(v.name ?? v.title ?? "");
      app.get(path, async ({ elder }) => db.select().from(table as PgTable).where(eq(table.elderId, elder.id)));
      app.post(path, async (req) => {
        const v = schema.parse(req.body);
        const [row] = await db.insert(table as PgTable).values({ ...v, elderId: req.elder.id }).returning();
        await done(req.elder.id, req.actor.name, "新增", nameOf(v));
        return row;
      });
      app.put<WithId>(`${path}/:id`, async (req) => {
        const v = schema.parse(req.body);
        const rows = (await db.update(table as PgTable).set(v).where(mine(req.params.id, req.elder.id)).returning()) as unknown[];
        if (!rows.length) throw notFound(label);
        await done(req.elder.id, req.actor.name, "修改", nameOf(v));
        return rows[0];
      });
      app.delete<WithId>(`${path}/:id`, async (req) => {
        const rows = (await db.delete(table as PgTable).where(mine(req.params.id, req.elder.id)).returning()) as Record<string, unknown>[];
        if (!rows.length) throw notFound(label);
        await done(req.elder.id, req.actor.name, "刪除", nameOf(rows[0]!));
        return { ok: true };
      });
    }
    const replan = (elderId: string) => invalidatePlans(ctx, elderId);

    /* ---------- 總覽 ---------- */
    app.get("/me", async ({ elder, actor }) => ({ user: actor, elder: { name: elder.name, nickname: elder.nickname }, isDemo: elder.id === DEMO.elderId && ctx.env.DEMO_TOOLS }));
    app.get("/overview", async ({ elder }) => {
      const now = ctx.clock.now();
      const today = twDate(now);
      const [device] = await db.select().from(deviceStatus).where(eq(deviceStatus.elderId, elder.id));
      const [mood] = await db.select().from(moodLogs).where(eq(moodLogs.elderId, elder.id)).orderBy(desc(moodLogs.createdAt)).limit(1);
      const trip = await activeTrip(ctx, elder.id);
      return {
        device: device ?? null, mood: mood ?? null, mapsSpentUsd: await mapsSpentToday(ctx), mapsBudgetUsd: ctx.env.MAPS_DAILY_BUDGET_USD,
        trip: trip && { id: trip.id, destinationName: trip.destinationName, startedAt: trip.startedAt },
        today: await db.select().from(calendarEvents).where(and(eq(calendarEvents.elderId, elder.id), eq(calendarEvents.date, today))).orderBy(asc(calendarEvents.time)),
        reminders: await db.select().from(occurrences).where(and(eq(occurrences.elderId, elder.id), gte(occurrences.scheduledFor, twDateTime(today, "00:00")), eq(occurrences.needsResponse, true))).orderBy(desc(occurrences.scheduledFor)).limit(20),
        deviceLogs: await db.select().from(deviceLogs).where(eq(deviceLogs.elderId, elder.id)).orderBy(desc(deviceLogs.createdAt)).limit(8),
      };
    });

    /* ---------- 長者資料 ---------- */
    app.get("/elder", async ({ elder }) => {
      const { pinHash: _h, pinFails: _f, pinLockedUntil: _l, ...rest } = elder;
      return rest;
    });
    app.put("/elder", async (req) => {
      const v = ElderProfileInput.parse(req.body);
      await db.update(elders).set(v).where(eq(elders.id, req.elder.id));
      await audit(ctx, req.elder.id, req.actor.name, "修改", "長者資料");
      await replan(req.elder.id);
      ctx.bus.changed(req.elder.id, "elder");
      return { ok: true };
    });
    app.post("/elder/pin", async (req) => {
      const { pin } = ResetPin.parse(req.body);
      await db.update(elders).set({ pinHash: await hashSecret(pin), pinFails: 0, pinLockedUntil: null }).where(eq(elders.id, req.elder.id));
      await audit(ctx, req.elder.id, req.actor.name, "重設", "長者登入密碼");
      return { ok: true };
    });
    app.post("/password", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req) => {
      const b = z.object({ current: z.string().max(200), next: NewPassword }).parse(req.body);
      const s = await sessionOf(ctx, req, "family");
      await changePassword(ctx, req.actor.id, b.current, b.next, s!.tokenHash);
      await audit(ctx, req.elder.id, req.actor.name, "更改", "自己的登入密碼");
      return { ok: true };
    });
    crud("/members", "家人", familyMembers, FamilyMemberInput, "members");

    /* ---------- 常去地點 ---------- */
    const afterPlaces = async (elderId: string) => replan(elderId);
    crud("/places", "地點", places, PlaceInput.transform((p) => ({ ...p, geocodedAt: p.lat === null ? null : ctx.clock.now() })), "places", afterPlaces);
    app.get<{ Querystring: { q?: string; session?: string } }>("/maps/autocomplete", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (req) => {
      const q = (req.query.q ?? "").trim().slice(0, 100);
      if (q.length < 2) return [];
      return maps.autocomplete(ctx, q, req.query.session ?? crypto.randomUUID(), coords(await homeOf(ctx, req.elder.id))).catch(mapsError);
    });
    app.get<{ Querystring: { placeId?: string; session?: string; address?: string } }>("/maps/resolve", async ({ query }) => {
      if (query.placeId) return maps.details(ctx, query.placeId, query.session ?? crypto.randomUUID()).catch(mapsError);
      const geo = query.address?.trim() ? await maps.geocode(ctx, query.address.trim().slice(0, 200)).catch(mapsError) : null;
      if (!geo) throw new AppError(404, "地圖上找不到這個地址，請換個寫法試試。", "no_geocode");
      return geo;
    });

    /* ---------- 行事曆 ---------- */
    async function checkEvent(elderId: string, e: CalendarEventInput) {
      let placeId = e.placeId;
      if (placeId) {
        const [p] = await db.select({ id: places.id }).from(places).where(and(eq(places.id, placeId), eq(places.elderId, elderId)));
        if (!p) throw notFound("這個地點");
      } else if (e.visit && !e.address) {
        // 回診只填醫院名稱時，對應同名的常去地點
        const hospitals = await db.select().from(places).where(and(eq(places.elderId, elderId), eq(places.type, "hospital")));
        placeId = hospitals.find((h) => h.name === e.visit!.hospital)?.id ?? null;
      }
      const { visit, ...row } = e;
      return { row: { ...row, placeId, address: placeId ? null : e.address || null }, visit: e.type === "visit" ? visit : null };
    }
    async function saveVisit(eventId: string, visit: z.infer<typeof VisitDetail> | null) {
      await db.delete(visitInfos).where(eq(visitInfos.eventId, eventId));
      if (visit) await db.insert(visitInfos).values({ eventId, ...visit });
    }
    app.get("/events", async ({ elder }) => {
      const rows = await db.select({ e: calendarEvents, v: visitInfos }).from(calendarEvents).leftJoin(visitInfos, eq(visitInfos.eventId, calendarEvents.id))
        .where(eq(calendarEvents.elderId, elder.id)).orderBy(asc(calendarEvents.date), asc(calendarEvents.time));
      return rows.map(({ e, v }) => ({ ...e, visit: v }));
    });
    const eventSaved = async (elderId: string, actor: string, action: string, title: string) => {
      await audit(ctx, elderId, actor, action, `行程：${title}`);
      await replan(elderId);
      ctx.bus.changed(elderId, "calendar");
    };
    app.post("/events", async (req) => {
      const { row, visit } = await checkEvent(req.elder.id, CalendarEventInput.parse(req.body));
      const [e] = await db.insert(calendarEvents).values({ ...row, elderId: req.elder.id }).returning();
      await saveVisit(e!.id, visit);
      await eventSaved(req.elder.id, req.actor.name, "新增", row.title);
      return { ...e, visit };
    });
    app.put<WithId>("/events/:id", async (req) => {
      const { row, visit } = await checkEvent(req.elder.id, CalendarEventInput.parse(req.body));
      const [e] = await db.update(calendarEvents).set(row).where(and(eq(calendarEvents.id, req.params.id), eq(calendarEvents.elderId, req.elder.id))).returning();
      if (!e) throw notFound("這個行程");
      await saveVisit(e.id, visit);
      await eventSaved(req.elder.id, req.actor.name, "修改", row.title);
      return { ...e, visit };
    });
    app.delete<WithId>("/events/:id", async (req) => {
      const [e] = await db.delete(calendarEvents).where(and(eq(calendarEvents.id, req.params.id), eq(calendarEvents.elderId, req.elder.id))).returning();
      if (!e) throw notFound("這個行程");
      await eventSaved(req.elder.id, req.actor.name, "刪除", e.title);
      return { ok: true };
    });

    /* ---------- 活動紀錄與照護紀錄 ---------- */
    app.get<{ Querystring: { month?: string } }>("/activities", async ({ elder, query }) => {
      const month = /^\d{4}-\d{2}$/.test(query.month ?? "") ? query.month! : twDate(ctx.clock.now()).slice(0, 7);
      return monthActivities(ctx, elder.id, month);
    });
    app.put<WithId>("/activities/:id", async (req) => familyActivity(ctx, req.elder.id, req.params.id, ActivityRecordInput.parse(req.body), req.actor.name));
    app.get("/care-records", async ({ elder }) => db.select().from(careRecords).where(eq(careRecords.elderId, elder.id)).orderBy(desc(careRecords.date), desc(careRecords.createdAt)));
    app.post("/care-records", async (req) => {
      const v = CareRecordInput.parse(req.body);
      const [row] = await db.insert(careRecords).values({ ...v, elderId: req.elder.id, author: req.actor.name, createdAt: ctx.clock.now() }).returning();
      await audit(ctx, req.elder.id, req.actor.name, "新增", `照護紀錄：${v.date}`);
      ctx.bus.changed(req.elder.id, "care-records");
      return row;
    });
    app.put<WithId>("/care-records/:id", async (req) => {
      const v = CareRecordInput.parse(req.body);
      const [row] = await db.update(careRecords).set({ ...v, author: req.actor.name }).where(and(eq(careRecords.id, req.params.id), eq(careRecords.elderId, req.elder.id))).returning();
      if (!row) throw notFound("這筆照護紀錄");
      await audit(ctx, req.elder.id, req.actor.name, "修改", `照護紀錄：${v.date}`);
      ctx.bus.changed(req.elder.id, "care-records");
      return row;
    });
    app.delete<WithId>("/care-records/:id", async (req) => {
      const [row] = await db.delete(careRecords).where(and(eq(careRecords.id, req.params.id), eq(careRecords.elderId, req.elder.id))).returning();
      if (!row) throw notFound("這筆照護紀錄");
      await audit(ctx, req.elder.id, req.actor.name, "刪除", `照護紀錄：${row.date}`);
      ctx.bus.changed(req.elder.id, "care-records");
      return { ok: true };
    });

    /* ---------- 生活照護 ---------- */
    crud("/reminders", "提醒", reminders, ReminderInput, "reminders");

    /* ---------- 懷舊素材與歌曲 ---------- */
    crud("/songs", "歌曲", songs, SongInput, "songs");
    app.post<WithId>("/songs/:id/audio", async (req) => {
      const [song] = await db.select().from(songs).where(and(eq(songs.id, req.params.id), eq(songs.elderId, req.elder.id)));
      if (!song) throw notFound("這首歌");
      const part = await req.file();
      if (!part) throw new AppError(400, "沒有收到音檔");
      const { file } = await saveUpload(ctx, req.elder.id, await part.toBuffer(), ["audio"]);
      await db.update(songs).set({ fileId: file.id }).where(eq(songs.id, song.id));
      if (song.fileId) await removeFile(ctx, song.fileId);
      ctx.bus.changed(req.elder.id, "songs");
      return { ok: true };
    });
    app.get("/materials", async ({ elder }) => db.select().from(materials).where(eq(materials.elderId, elder.id)).orderBy(desc(materials.createdAt), asc(materials.title)));
    app.post("/materials", async (req) => {
      const part = await req.file();
      if (!part) throw new AppError(400, "請選一個檔案");
      const bytes = await part.toBuffer();
      const meta = part.fields.meta;
      const raw = meta && !Array.isArray(meta) && meta.type === "field" ? String(meta.value) : "{}";
      const v = MaterialInput.parse(JSON.parse(raw));
      const { file, media } = await saveUpload(ctx, req.elder.id, bytes, ["photo", "video", "audio"]);
      const [m] = await db.insert(materials).values({ ...v, elderId: req.elder.id, fileId: file.id, media, createdAt: ctx.clock.now() }).returning();
      await audit(ctx, req.elder.id, req.actor.name, "上傳", `素材：${v.title}`);
      ctx.bus.changed(req.elder.id, "materials");
      // 照片上傳後順便加標籤；失敗不影響上傳，之後可以再按「加標籤」
      const tagged = media === "photo" ? await tagMaterial(ctx, req.elder.id, m!.id).catch((err: unknown) => { ctx.log.warn({ err: String(err) }, "照片加標籤失敗"); return null; }) : null;
      return tagged ?? m;
    });
    app.post<WithId>("/materials/:id/tags", async (req) => {
      const m = await tagMaterial(ctx, req.elder.id, req.params.id);
      if (!m) throw notFound("這張照片");
      return m;
    });
    /** 一次替全部照片加標籤（依序處理，避免一次送太多請求給 AI） */
    app.post("/materials/tags", async (req) => {
      const list = await db.select({ id: materials.id }).from(materials).where(and(eq(materials.elderId, req.elder.id), eq(materials.media, "photo")));
      let ai = 0;
      for (const { id } of list) if ((await tagMaterial(ctx, req.elder.id, id))?.tagSource === "ai") ai++;
      await audit(ctx, req.elder.id, req.actor.name, "加標籤", `懷舊照片 ${list.length} 張`);
      return { count: list.length, ai };
    });
    // 只能改說明文字。沒有任何路徑可以替換或編輯原始照片。
    app.put<WithId>("/materials/:id", async (req) => {
      const v = MaterialInput.parse(req.body);
      const [m] = await db.update(materials).set(v).where(and(eq(materials.id, req.params.id), eq(materials.elderId, req.elder.id))).returning();
      if (!m) throw notFound("這個素材");
      await audit(ctx, req.elder.id, req.actor.name, "修改", `素材說明：${v.title}`);
      ctx.bus.changed(req.elder.id, "materials");
      return m;
    });
    app.delete<WithId>("/materials/:id", async (req) => {
      const [m] = await db.delete(materials).where(and(eq(materials.id, req.params.id), eq(materials.elderId, req.elder.id))).returning();
      if (!m) throw notFound("這個素材");
      await db.update(materials).set({ pairedNowId: null }).where(and(eq(materials.elderId, req.elder.id), eq(materials.pairedNowId, m.id)));
      await removeFile(ctx, m.fileId);
      await audit(ctx, req.elder.id, req.actor.name, "刪除", `素材：${m.title}`);
      ctx.bus.changed(req.elder.id, "materials");
      return { ok: true };
    });
    app.get("/photos", async (req) => {
      if (!(await hasConsent(ctx, req.elder.id, "photo_share"))) return { allowed: false, photos: [] };
      const rows = await db.select({ p: photoRecords, h: healthReports }).from(photoRecords).leftJoin(healthReports, eq(healthReports.photoId, photoRecords.id))
        .where(eq(photoRecords.elderId, req.elder.id)).orderBy(desc(photoRecords.createdAt)).limit(60);
      await audit(ctx, req.elder.id, req.actor.name, "查看", "拍照記錄");
      return { allowed: true, photos: rows.map(({ p, h }) => ({ id: p.id, fileId: p.fileId, createdAt: p.createdAt, activity: h?.activity ?? "", feeling: h?.feeling ?? "" })) };
    });

    /* ---------- 出門與位置 ---------- */
    app.get("/trips", async ({ elder }) => tripHistory(ctx, elder.id));
    app.get("/live", async (req) => {
      const allowed = await hasConsent(ctx, req.elder.id, "live_location");
      const trip = await activeTrip(ctx, req.elder.id);
      if (!allowed || !trip) return { allowed, trip: trip && { destinationName: trip.destinationName }, position: null };
      const [p] = await db.select().from(locationPoints).where(eq(locationPoints.tripId, trip.id)).orderBy(desc(locationPoints.createdAt)).limit(1);
      return { allowed, trip: { destinationName: trip.destinationName, destination: trip.destination, path: trip.path }, position: p ? { lat: p.lat, lng: p.lng, at: p.createdAt } : null };
    });
    app.delete("/locations", async (req) => {
      const deleted = await deleteLocations(ctx, req.elder.id);
      await audit(ctx, req.elder.id, req.actor.name, "刪除", `位置紀錄 ${deleted} 筆`);
      return { deleted };
    });

    /* ---------- 通知與報告 ---------- */
    app.get("/notifications", async ({ elder }) => db.select().from(notifications).where(eq(notifications.elderId, elder.id)).orderBy(desc(notifications.createdAt)).limit(100));
    app.get("/sos", async ({ elder }) => db.select().from(sosEvents).where(eq(sosEvents.elderId, elder.id)).orderBy(desc(sosEvents.createdAt)).limit(30));
    const reportFor = async (elderId: string, date: string) =>
      (await db.select().from(dailyReports).where(and(eq(dailyReports.elderId, elderId), eq(dailyReports.date, date))))[0] ?? buildReport(ctx, elderId, date);
    const reportView = async (elder: { id: string; nickname: string }, r: { date: string; sections: { title: string; items: string[] }[]; overview?: DayOverview | null; createdAt: Date }, preview: boolean) => {
      const points = await chatPoints(ctx, elder.id, r.date);
      return { date: r.date, sections: r.sections, overview: r.overview ?? null, chats: points, createdAt: r.createdAt, text: reportText(elder.nickname, r, points), preview };
    };
    const reportDate = (raw: string) => {
      const date = DateStr.parse(raw);
      if (date > twDate(ctx.clock.now())) throw new AppError(400, "這一天還沒到");
      return date;
    };
    app.get<{ Params: { date: string } }>("/reports/:date", async ({ elder, params }) => {
      const date = reportDate(params.date);
      const now = ctx.clock.now();
      // 當天 20:00 前只顯示即時內容、不存檔，避免擋掉晚上的正式報告
      const early = date === twDate(now) && now < twDateTime(date, REPORT_TIME);
      return reportView(elder, early ? await composeReport(ctx, elder.id, date) : await reportFor(elder.id, date), early);
    });
    app.post<{ Params: { date: string } }>("/reports/:date/refresh", async ({ elder, params }) => {
      const date = reportDate(params.date);
      const now = ctx.clock.now();
      const early = date === twDate(now) && now < twDateTime(date, REPORT_TIME);
      return reportView(elder, await (early ? composeReport : buildReport)(ctx, elder.id, date), early);
    });
    app.post<{ Params: { date: string }; Body: { channel?: string } }>("/reports/:date/send", async (req) => {
      const channel = z.enum(["email", "line"]).parse(req.body?.channel);
      const date = reportDate(req.params.date);
      const report = await composeReport(ctx, req.elder.id, date);
      await notifyFamily(ctx, req.elder.id, { severity: "info", title: `${req.elder.nickname} ${date} 的報告`, body: reportText(req.elder.nickname, report, await chatPoints(ctx, req.elder.id, date)), refType: "report", refId: date }, [channel]);
      return { ok: true, simulated: ctx.notify[channel].simulated };
    });
    app.get("/cognition", async ({ elder }) => cognitionTrend(ctx, elder.id));
    app.get("/interactions", async ({ elder }) => {
      const since = twDateTime(addDays(twDate(ctx.clock.now()), -13), "00:00");
      const summaryOk = await hasConsent(ctx, elder.id, "chat_summary");
      const [counts] = await db.select({ chats: sql<number>`count(*)::int`, turns: sql<number>`coalesce(sum(${chats.turnCount}),0)::int` }).from(chats).where(and(eq(chats.elderId, elder.id), gte(chats.startedAt, since)));
      return {
        since: twDate(since), counts,
        activity: await db.select({ type: interactionLogs.type, n: sql<number>`count(*)::int` }).from(interactionLogs).where(and(eq(interactionLogs.elderId, elder.id), gte(interactionLogs.createdAt, since))).groupBy(interactionLogs.type),
        moods: await db.select().from(moodLogs).where(and(eq(moodLogs.elderId, elder.id), gte(moodLogs.createdAt, since))).orderBy(desc(moodLogs.createdAt)),
        topSongs: await db.select({ title: songs.title, plays: songs.playCount }).from(songs).where(and(eq(songs.elderId, elder.id), gte(songs.playCount, 1))).orderBy(desc(songs.playCount)).limit(5),
        summaryAllowed: summaryOk,
        // 撤回同意後，過去的摘要也不再顯示
        summaries: summaryOk ? await db.select().from(chatSummaries).where(eq(chatSummaries.elderId, elder.id)).orderBy(desc(chatSummaries.createdAt)).limit(20) : [],
      };
    });

    /* ---------- 隱私 ---------- */
    /* ---------- 去識別化匯出 ---------- */
    app.get<{ Params: { dataset: string } }>("/export/:dataset", async (req, reply) => {
      const dataset = z.enum(Object.keys(EXPORT_DATASETS) as [ExportDataset, ...ExportDataset[]]).parse(req.params.dataset.replace(/\.csv$/, ""));
      const csv = await exportCsv(ctx, req.elder.id, dataset);
      await audit(ctx, req.elder.id, req.actor.name, "匯出", `去識別化資料：${EXPORT_DATASETS[dataset]}`);
      return reply
        .header("content-type", "text/csv; charset=utf-8")
        .header("content-disposition", `attachment; filename="${exportFileName(dataset, ctx.clock.now())}"`)
        .header("cache-control", "no-store")
        .send(csv);
    });

    app.get("/privacy", async ({ elder, actor }) => ({
      guardian: actor.guardian,
      consents: await Promise.all(CONSENT_SCOPES.map(async (scope) => {
        const c = await latestConsent(ctx, elder.id, scope);
        return { scope, granted: c?.granted ?? false, by: c?.grantedBy ?? null, at: c?.createdAt ?? null };
      })),
      history: await db.select().from(consentRecords).where(eq(consentRecords.elderId, elder.id)).orderBy(desc(consentRecords.createdAt)).limit(20),
      audit: await db.select().from(auditLogs).where(eq(auditLogs.elderId, elder.id)).orderBy(desc(auditLogs.createdAt)).limit(50),
      locationCount: (await db.select({ n: sql<number>`count(*)::int` }).from(locationPoints).where(eq(locationPoints.elderId, elder.id)))[0]!.n,
      retentionDays: elder.locationRetentionDays,
    }));
    app.post("/consents", async (req) => {
      if (!req.actor.guardian) throw new AppError(403, "只有長者本人或法定代理人可以更改", "not_guardian");
      const b = ConsentInput.parse(req.body);
      await setConsent(ctx, req.elder.id, b.scope, b.granted, "guardian", req.actor.id);
      return { ok: true };
    });

    /* ---------- 重設展示資料 ---------- */
    app.post("/reset-demo", async (req) => {
      // 真實長者的資料永遠不能從這裡清掉
      if (!ctx.env.DEMO_TOOLS || req.elder.id !== DEMO.elderId) throw new AppError(403, "只有展示用的長者可以重設", "not_demo");
      await seedDemo(ctx);
      ctx.bus.changed(req.elder.id, "all");
      return { ok: true };
    });
  }, { prefix: "/api/family" });
}
