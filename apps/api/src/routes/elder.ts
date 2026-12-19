import {
  ActivityAction, addDays, ChatMessage, ChatStart, CONSENT_SCOPES, ConsentInput, CoughInput, DestinationAsk, HealthReportInput, LANGUAGES, LatLngOnly, MoodInput, RespondInput, SosInput,
  placeMapUrl, spokenTime, TripCreate, TripFinish, TripPosition, TripStart, twDate, twDateTime,
} from "@memo/shared";
import { and, asc, desc, eq, gte, like, lt } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  activityLogs, calendarEvents, deviceStatus, familyMembers, healthReports, interactionLogs, materials, moodLogs, occurrences, photoRecords, places, playlists, songs, visitInfos,
} from "../db/schema.ts";
import { ACTIVITIES } from "../adapters/ai.ts";
import { MAX_AUDIO_BYTES } from "../adapters/asr.ts";
import { sessionOf } from "../services/auth.ts";
import { cognitionTrend } from "../services/cognition.ts";
import { recommendationsFor } from "../services/recommend.ts";
import { chatPoints, composeReport } from "../services/report.ts";
import { DEMO } from "../db/seed.ts";
import { elderContext, endChat, recordCough, sendChat, startChat } from "../services/chat.ts";
import { latestConsent, setConsent } from "../services/consent.ts";
import { withAi, type Ctx } from "../services/context.ts";
import { AppError, notFound } from "../services/errors.ts";
import { removeFile, saveUpload } from "../services/files.ts";
import { currentOccurrence, respond, toView } from "../services/occurrences.ts";
import { dueItems } from "../services/scheduler.ts";
import { elderActivity, monthActivities } from "../services/activities.ts";
import { raiseSos, sosDeliveries } from "../services/sos.ts";
import { todayPlans, type Elder } from "../services/travel.ts";
import { activeTrip, askDestination, createTrip, deleteLocations, finishTrip, getTrip, loadElder, recordPosition, replanTrip, startTrip, tripView } from "../services/trips.ts";

declare module "fastify" {
  interface FastifyRequest {
    elder: Elder;
    actor: { id: string; name: string; guardian: boolean };
  }
}
type WithId = { Params: { id: string } };

export function elderRoutes(root: FastifyInstance, ctx: Ctx) {
  void root.register(async (app) => {
    app.addHook("preHandler", async (req) => {
      const s = await sessionOf(ctx, req, "elder");
      if (!s) throw new AppError(401, "請先登入", "login");
      req.elder = await loadElder(ctx, s.elderId);
    });
    const { db } = ctx;

    app.get("/me", async ({ elder }) => {
      const [device] = await db.select().from(deviceStatus).where(eq(deviceStatus.elderId, elder.id));
      return { name: elder.name, nickname: elder.nickname, languages: elder.languages, battery: device?.battery ?? null, dock: device?.dock ?? "undocked" };
    });

    /* ---------- 今日摘要與認知趨勢：長者看得到家人看到的同一份 ---------- */
    app.get("/summary", async ({ elder }) => {
      const today = twDate(ctx.clock.now());
      const { overview } = await composeReport(ctx, elder.id, today);
      return { chats: await chatPoints(ctx, elder.id, today), text: overview.text, status: overview.status, did: overview.did, attention: overview.attention };
    });
    app.get("/cognition", async ({ elder }) => ({ ...(await cognitionTrend(ctx, elder.id)), isDemo: elder.id === DEMO.elderId && ctx.env.DEMO_TOOLS }));

    /* ---------- 提醒 ---------- */
    app.get("/occurrence", async ({ elder }) => ({ occurrence: await currentOccurrence(ctx, elder.id) }));
    app.post<WithId>("/occurrences/:id/respond", async (req) => {
      const b = RespondInput.parse(req.body);
      return respond(ctx, req.elder.id, req.params.id, b.intent, b.transcript, b.via);
    });
    app.get("/reminders/today", async ({ elder }) => {
      const today = twDate(ctx.clock.now());
      const [due, done] = await Promise.all([
        dueItems(ctx, elder),
        db.select().from(occurrences).where(and(eq(occurrences.elderId, elder.id), like(occurrences.dedupeKey, `%${today}%`))),
      ]);
      const byKey = new Map<string, (typeof done)[number]>();
      for (const o of done.sort((a, b) => +a.scheduledFor - +b.scheduledFor)) byKey.set(o.dedupeKey.replace(/#\d+$/, ""), o);
      const rules = due
        .filter((d) => twDate(d.scheduledFor) === today && ["medication", "meal", "water", "visit", "other"].includes(d.kind) && !d.dedupeKey.startsWith("visit-soon"))
        .map((d) => {
          const o = byKey.get(d.dedupeKey);
          return { key: d.dedupeKey, kind: d.kind as string, title: d.title, at: d.scheduledFor.toISOString(), detail: d.lines.map((l) => l.value).join("　"), status: o ? (toView(o).status as string) : null };
        });
      // 今天行事曆上的活動（回診上面已經有了）；完成、延後、不參加照活動紀錄顯示
      const events = await db.select({ e: calendarEvents, v: visitInfos, log: activityLogs }).from(calendarEvents)
        .leftJoin(visitInfos, eq(visitInfos.eventId, calendarEvents.id)).leftJoin(activityLogs, eq(activityLogs.eventId, calendarEvents.id))
        .where(and(eq(calendarEvents.elderId, elder.id), eq(calendarEvents.date, today)));
      const LOG_STATUS = { done: "done", postponed: "later", skipped: "skipped", pending: null } as const;
      const activities = events.filter(({ e, v }) => e.time && !v).map(({ e, log }) => ({
        key: `event:${e.id}`, kind: "event_soon", title: e.title, at: twDateTime(e.date, e.time!).toISOString(),
        detail: [spokenTime(e.time!), e.bring.length ? `要帶${e.bring.join("、")}` : ""].filter(Boolean).join("　"),
        status: log ? LOG_STATUS[log.status] : null,
      }));
      return [...rules, ...activities].sort((a, b) => a.at.localeCompare(b.at));
    });

    /* ---------- 行事曆與出行 ---------- */
    app.get<{ Querystring: { month?: string } }>("/calendar", async ({ elder, query }) => {
      const month = /^\d{4}-\d{2}$/.test(query.month ?? "") ? query.month! : twDate(ctx.clock.now()).slice(0, 7);
      return monthActivities(ctx, elder.id, month);
    });
    /** 活動卡片：完成、稍後提醒、不參加、出門物品打勾、自己選的心情與參與程度 */
    app.post<WithId>("/activities/:id", async (req) => {
      const log = await elderActivity(ctx, req.elder.id, req.params.id, ActivityAction.parse(req.body));
      return { status: log.status, completedAt: log.completedAt, participation: log.participation, mood: log.mood, checked: log.checked };
    });
    app.get("/travel/today", async ({ elder }) => todayPlans(ctx, elder));
    app.get("/places", async ({ elder }) =>
      (await db.select().from(places).where(eq(places.elderId, elder.id))).map((p) => ({ id: p.id, name: p.name, type: p.type, mode: p.mode, address: p.address, mapUrl: placeMapUrl(p) })),
    );
    app.post("/travel/ask", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req) =>
      askDestination(ctx, req.elder, DestinationAsk.parse(req.body).text),
    );
    app.get("/trips/active", async ({ elder }) => {
      const t = await activeTrip(ctx, elder.id);
      return { trip: t && tripView(t) };
    });
    app.post("/trips", async (req) => tripView(await createTrip(ctx, req.elder, TripCreate.parse(req.body).target)));
    app.get<WithId>("/trips/:id", async (req) => tripView(await getTrip(ctx, req.elder.id, req.params.id)));
    app.post<WithId>("/trips/:id/start", async (req) => tripView(await startTrip(ctx, req.elder, req.params.id, TripStart.parse(req.body).position)));
    app.post<WithId>("/trips/:id/replan", async (req) => {
      const r = await replanTrip(ctx, req.elder, req.params.id, LatLngOnly.parse(req.body));
      return { ok: r.ok, say: r.say, trip: tripView(r.trip) };
    });
    app.post<WithId>("/trips/:id/position", async (req) => {
      await recordPosition(ctx, req.elder.id, req.params.id, TripPosition.parse(req.body));
      return { ok: true };
    });
    app.post<WithId>("/trips/:id/finish", async (req) => tripView(await finishTrip(ctx, req.elder.id, req.params.id, TripFinish.parse(req.body).reason)));

    /* ---------- 求助 ---------- */
    app.get("/contacts", async ({ elder }) => {
      const rows = await db.select().from(familyMembers).where(eq(familyMembers.elderId, elder.id)).orderBy(desc(familyMembers.isCaregiver));
      return rows.map((m) => ({ id: m.id, name: m.name, relation: m.relation, phone: m.phone, isCaregiver: m.isCaregiver }));
    });
    app.post("/sos", async (req) => ({ id: (await raiseSos(ctx, req.elder.id, SosInput.parse(req.body))).id }));
    app.get<WithId>("/sos/:id", async (req) => sosDeliveries(ctx, req.elder.id, req.params.id));

    /* ---------- 聊天 ---------- */
    app.post("/chats", async (req) => startChat(ctx, req.elder, ChatStart.parse(req.body).language));
    app.post<WithId>("/chats/:id/cough", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req) => recordCough(ctx, req.elder, req.params.id, CoughInput.parse(req.body)));
    app.post<WithId>("/chats/:id/messages", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req) =>
      ((b) => sendChat(ctx, req.elder, req.params.id, b.text, b.speechMs))(ChatMessage.parse(req.body)),
    );
    app.post<WithId>("/chats/:id/end", async (req) => endChat(ctx, req.elder, req.params.id));

    /* ---------- 回憶時光 ---------- */
    app.get("/materials", async ({ elder }) => db.select().from(materials).where(eq(materials.elderId, elder.id)).orderBy(desc(materials.createdAt), asc(materials.title)));
    app.post<WithId & { Body: { asked?: unknown } }>("/materials/:id/question", async (req) => {
      const [m] = await db.select().from(materials).where(and(eq(materials.id, req.params.id), eq(materials.elderId, req.elder.id)));
      if (!m) throw notFound("這張照片");
      const asked = Array.isArray(req.body?.asked) ? req.body.asked.filter((x): x is string => typeof x === "string").slice(-8).map((x) => x.slice(0, 100)) : [];
      if (asked.length === 0) await db.insert(interactionLogs).values({ elderId: req.elder.id, type: "memory", detail: m.title, createdAt: ctx.clock.now() });
      const { value, provider } = await withAi(ctx, (ai) => ai.memoryQuestion(elderContext(req.elder), m, asked));
      return { question: value, provider };
    });

    /* ---------- 老歌 ---------- */
    /** 依出生年代推薦的歌與照片 */
    app.get("/recommendations", async ({ elder }) => recommendationsFor(ctx, elder));
    app.get("/songs", async ({ elder }) => ({
      songs: await db.select().from(songs).where(eq(songs.elderId, elder.id)).orderBy(asc(songs.decade), asc(songs.title)),
      playlists: await db.select().from(playlists).where(eq(playlists.elderId, elder.id)),
    }));
    app.post<WithId & { Body: { favorite?: boolean } }>("/songs/:id/favorite", async (req) => {
      await db.update(songs).set({ favorite: req.body?.favorite === true }).where(and(eq(songs.id, req.params.id), eq(songs.elderId, req.elder.id)));
      ctx.bus.changed(req.elder.id, "songs");
      return { ok: true };
    });
    app.post<WithId>("/songs/:id/played", async (req) => {
      const [s] = await db.select().from(songs).where(and(eq(songs.id, req.params.id), eq(songs.elderId, req.elder.id)));
      if (!s) throw notFound("這首歌");
      await db.update(songs).set({ playCount: s.playCount + 1 }).where(eq(songs.id, s.id));
      await db.insert(interactionLogs).values({ elderId: req.elder.id, type: "song", detail: s.title, createdAt: ctx.clock.now() });
      return { ok: true };
    });

    /* ---------- 心情、拍照 ---------- */
    app.post("/moods", async (req) => {
      const b = MoodInput.parse(req.body);
      const { value, provider } = await withAi(ctx, (ai) => ai.mood(elderContext(req.elder), b.mood, b.note));
      await db.insert(moodLogs).values({ elderId: req.elder.id, mood: b.mood, note: b.note, reply: value.reply, createdAt: ctx.clock.now() });
      ctx.bus.changed(req.elder.id, "moods");
      return { reply: value.reply, activity: value.activity, activityLabel: ACTIVITIES[value.activity], provider };
    });
    /** 長者自己的相簿：拍照記錄的照片，連同當時在做什麼、覺得怎麼樣 */
    app.get("/photos", async ({ elder }) => {
      const rows = await db.select({ p: photoRecords, h: healthReports }).from(photoRecords).leftJoin(healthReports, eq(healthReports.photoId, photoRecords.id))
        .where(eq(photoRecords.elderId, elder.id)).orderBy(desc(photoRecords.createdAt)).limit(200);
      return rows.map(({ p, h }) => ({ id: p.id, fileId: p.fileId, createdAt: p.createdAt, activity: h?.activity ?? "", feeling: h?.feeling ?? "" }));
    });
    /** 長者說不要留：照片檔一起刪掉；當時的回答還在，只是不再連著照片 */
    app.delete<WithId>("/photos/:id", async (req) => {
      const [p] = await db.delete(photoRecords).where(and(eq(photoRecords.id, req.params.id), eq(photoRecords.elderId, req.elder.id))).returning();
      if (!p) throw notFound("這張照片");
      await removeFile(ctx, p.fileId);
      ctx.bus.changed(req.elder.id, "photos");
      return { ok: true };
    });
    /** 把一句錄音轉成文字。錄音不落地，轉完就丟 */
    app.post<{ Querystring: { language?: string } }>("/transcribe", { config: { rateLimit: { max: 40, timeWindow: "1 minute" } } }, async (req) => {
      if (!ctx.asr) throw new AppError(409, "這台主機沒有開語音轉文字服務", "asr_off");
      const language = z.enum(LANGUAGES).catch("國語").parse(req.query.language);
      const part = await req.file();
      if (!part) throw new AppError(400, "沒有收到錄音");
      const audio = await part.toBuffer();
      if (audio.length > MAX_AUDIO_BYTES) throw new AppError(413, "錄音太長了");
      if (!/^audio\/|^video\/webm/.test(part.mimetype)) throw new AppError(400, "這不是錄音檔");
      try {
        return { text: await ctx.asr.transcribe(audio, part.mimetype, language) };
      } catch (err) {
        ctx.log.warn({ err }, "語音轉文字失敗");
        throw new AppError(502, "現在聽不清楚，再說一次好嗎？", "asr_failed");
      }
    });
    app.post("/photos", async (req) => {
      const part = await req.file();
      if (!part) throw new AppError(400, "沒有收到照片");
      const { file } = await saveUpload(ctx, req.elder.id, await part.toBuffer(), ["photo"]);
      const [p] = await db.insert(photoRecords).values({ elderId: req.elder.id, fileId: file.id, createdAt: ctx.clock.now() }).returning();
      ctx.bus.changed(req.elder.id, "photos");
      return { id: p!.id };
    });
    app.post("/health", async (req) => {
      const b = HealthReportInput.parse(req.body);
      if (b.photoId) {
        const [p] = await db.select().from(photoRecords).where(and(eq(photoRecords.id, b.photoId), eq(photoRecords.elderId, req.elder.id)));
        if (!p) throw notFound("這張照片");
      }
      await db.insert(healthReports).values({ elderId: req.elder.id, ...b, createdAt: ctx.clock.now() });
      ctx.bus.changed(req.elder.id, "photos");
      return { ok: true };
    });

    /* ---------- 隱私 ---------- */
    app.get("/consents", async ({ elder }) =>
      Promise.all(CONSENT_SCOPES.map(async (scope) => ({ scope, granted: (await latestConsent(ctx, elder.id, scope))?.granted ?? false }))),
    );
    app.post("/consents", async (req) => {
      const b = ConsentInput.parse(req.body);
      await setConsent(ctx, req.elder.id, b.scope, b.granted, "elder", null);
      return { ok: true };
    });
    app.delete("/locations", async ({ elder }) => ({ deleted: await deleteLocations(ctx, elder.id) }));
  }, { prefix: "/api/elder" });
}
