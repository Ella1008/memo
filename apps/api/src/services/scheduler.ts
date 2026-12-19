import {
  activitySpeech, addDays, photoFits, DAY, longDate, MINUTE, MODE_LABEL, spokenMinutes, spokenTime, twDate, twDateTime, twTime, twWeekday,
} from "@memo/shared";
import { and, asc, eq, gte, inArray, isNotNull, lt, lte } from "drizzle-orm";
import { MockRobot } from "../adapters/robot.ts";
import {
  activityLogs, calendarEvents, chatMetrics, chats, dailyReports, deviceLogs, deviceStatus, elders, mapsCache, mealLogs, medicationLogs, occurrences, photoRecords, places,
  reminders, routePlans, sessions, systemState, visitInfos,
} from "../db/schema.ts";
import { DEMO } from "../db/seed.ts";
import { closeIdleChats } from "./chat.ts";
import type { Ctx } from "./context.ts";
import { maps } from "./maps.ts";
import { notifyFamily } from "./notifications.ts";
import { dispatch, enqueue, expire, GENTLE, type NewOccurrence } from "./occurrences.ts";
import { buildReport, chatPoints, reportText } from "./report.ts";
import { ensurePlans, type Elder } from "./travel.ts";
import { activeTrip, closeStaleTrips, deleteLocations } from "./trips.ts";

const GRACE = 15 * MINUTE;
/** 活動開始幾分鐘後，問長者要不要拍一張。剛開始時還在準備，先不打擾 */
export const PHOTO_ASK_AFTER = 10 * MINUTE;
export const VISIT_EVE_TIME = "19:00";
/** 回診當天在看診前幾小時提醒（前一天晚上另外提醒一次） */
export const VISIT_HOURS_BEFORE = [2, 1] as const;
export const BRIEF_TIME = "07:02";
export const REPORT_TIME = "20:00";
/** 資料保存期限（天）。聊天原文在每段聊天結束時就已刪除，這裡刪的是聊天紀錄與聊天重點 */
export const RETENTION_DAYS = { chats: 30, reports: 90, chatMetrics: 365 } as const;
const LOW_BATTERY = 20;

/** until：過了這個時間就不再補播；要回應的提醒會記成錯過並通知照護者 */
interface Due extends NewOccurrence {
  until: Date;
}
const after = (d: Date, ms: number) => new Date(d.getTime() + ms);

export async function dueItems(ctx: Ctx, elder: Elder): Promise<Due[]> {
  const now = ctx.clock.now();
  const today = twDate(now);
  const nick = elder.nickname;
  const out: Due[] = [];

  /* 用藥、用餐、其他：前後各看一天，處理跨午夜 */
  const rules = await ctx.db.select().from(reminders).where(and(eq(reminders.elderId, elder.id), eq(reminders.enabled, true)));
  for (const r of rules) {
    for (const date of [addDays(today, -1), today, addDays(today, 1)]) {
      if (!r.weekdays.includes(twWeekday(date))) continue;
      const at = twDateTime(date, r.time);
      const t = spokenTime(r.time);
      out.push({
        dedupeKey: `reminder:${r.id}:${date}:${r.time}`, kind: r.kind, refId: r.id, title: r.title, scheduledFor: at, until: after(at, GRACE), needsResponse: true,
        speech:
          r.kind === "medication" ? `${nick}，${t}了，該吃${r.title}囉。${r.detail ? `${r.detail}。` : ""}吃好了，請跟我說「吃了」。`
          : r.kind === "meal" ? `${nick}，${t}了，該吃${r.title}囉。${r.detail ? `${r.detail}。` : ""}吃過了，請跟我說「吃了」。`
          : r.kind === "water" ? `${nick}，${t}了，喝幾口水休息一下吧。${r.detail ? `${r.detail}。` : ""}喝好了，請跟我說「喝了」。`
          : `${nick}，${t}了。${r.title}。${r.detail}`,
        lines: [{ label: "時間", value: t }, ...(r.detail ? [{ label: "說明", value: r.detail }] : [])],
      });
      if (r.kind === "medication" && r.prepMinutes > 0) {
        out.push({
          dedupeKey: `prep:${r.id}:${date}:${r.time}`, kind: "medication_prep", refId: r.id, title: `準備${r.title}`,
          scheduledFor: after(at, -r.prepMinutes * MINUTE), until: at, needsResponse: false,
          speech: `${nick}，再${spokenMinutes(r.prepMinutes)}要吃${r.title}。先把藥和溫開水準備好。`,
          lines: [{ label: "幾點吃", value: t }, { label: "先準備", value: "藥、溫開水" }],
        });
      }
    }
  }

  /* 行事曆：今天與明天 */
  const rows = await ctx.db
    .select({ e: calendarEvents, v: visitInfos, plan: routePlans, place: places, log: activityLogs })
    .from(calendarEvents)
    .leftJoin(visitInfos, eq(visitInfos.eventId, calendarEvents.id))
    .leftJoin(routePlans, eq(routePlans.eventId, calendarEvents.id))
    .leftJoin(places, eq(places.id, calendarEvents.placeId))
    .leftJoin(activityLogs, eq(activityLogs.eventId, calendarEvents.id))
    .where(and(eq(calendarEvents.elderId, elder.id), gte(calendarEvents.date, today), lte(calendarEvents.date, addDays(today, 1))))
    .orderBy(asc(calendarEvents.time));
  const onTheWay = (await activeTrip(ctx, elder.id)) !== null;

  for (const { e, v, plan, place, log } of rows) {
    if (!e.time) continue;
    // 已經完成或說不參加的活動，不再提醒
    if (log?.status === "done" || log?.status === "skipped") continue;
    const at = twDateTime(e.date, e.time);
    const key = `${e.id}:${e.date}:${e.time}`;
    const t = spokenTime(e.time);
    if (v) {
      const where = [v.department, v.room, v.doctor && `${v.doctor}醫師`].filter(Boolean).join(" ");
      const bring = v.bring.join("、");
      const lines = [
        { label: "醫院", value: v.hospital }, { label: "時間", value: `${longDate(e.date)} ${t}` },
        ...(where ? [{ label: "看診", value: where }] : []), ...(bring ? [{ label: "要帶", value: bring }] : []),
      ];
      const visit = (stage: string, when: Date, speech: string, needsResponse = true): Due => ({
        dedupeKey: `visit-${stage}:${key}`, kind: "visit", refId: e.id, title: `回診：${v.hospital}`, speech, lines, needsResponse,
        scheduledFor: when, until: at < after(when, 4 * 60 * MINUTE) ? at : after(when, 4 * 60 * MINUTE),
      });
      const tail = `${bring ? `記得帶${bring}。` : ""}聽到了，請跟我說「知道了」。`;
      const hospital = v.hospital.replace(/（.*?）|\(.*?\)/g, "");
      out.push(visit("eve", twDateTime(addDays(e.date, -1), VISIT_EVE_TIME), `${nick}，明天${t}要去${hospital}${v.department ? `看${v.department}` : ""}。${tail}`));
      const [first, last] = VISIT_HOURS_BEFORE;
      const lastAt = after(at, -last * 60 * MINUTE);
      // 下一次提醒的時間到了就不補播這一次，免得同一件事連著講兩遍
      out.push({ ...visit(`${first}h`, after(at, -first * 60 * MINUTE), e.speech ? `${e.speech}聽到了，請跟我說「知道了」。` : `${nick}，今天${t}要去${hospital}${v.department ? `看${v.department}` : ""}。${tail}`), until: lastAt });
      // 已經在路上就不必再回應，畫面照樣提醒
      out.push(visit(`${last}h`, lastAt, `${nick}，再一個小時就要看診了，${t}在${hospital}${where ? `，${where}` : ""}。${onTheWay ? "" : tail}`, !onTheWay));
    } else {
      const lead = e.remindMinutes * MINUTE;
      out.push({
        dedupeKey: `soon:${key}`, kind: "event_soon", refId: e.id, title: e.title, scheduledFor: after(at, -lead), until: lead > 0 ? at : after(at, GRACE), needsResponse: false,
        speech: activitySpeech(nick, { title: e.title, time: e.time, category: e.category, speech: e.speech, remindMinutes: e.remindMinutes }),
        lines: [
          { label: "時間", value: t }, ...(place ? [{ label: "地點", value: place.name }] : []),
          ...(e.bring.length ? [{ label: "要帶", value: e.bring.join("、") }] : []), ...(e.note ? [{ label: "說明", value: e.note }] : []),
        ],
      });
    }
    /* 長者說「稍後提醒」：時間到再叫一次 */
    if (log?.status === "postponed" && log.remindAt) {
      out.push({
        dedupeKey: `later:${e.id}:${log.remindAt.toISOString()}`, kind: "event_soon", refId: e.id, title: e.title, scheduledFor: log.remindAt, until: after(log.remindAt, GRACE),
        needsResponse: false, speech: `${nick}，剛剛說等一下再做。現在要不要${e.title}？`, lines: [{ label: "活動", value: e.title }],
      });
    }
    /* 活動開始後問要不要拍一張。延後的活動從延後的時間算起；走在路上、剛剛已經拍過就不問 */
    const began = log?.status === "postponed" && log.remindAt ? log.remindAt : at;
    const askAt = after(began, PHOTO_ASK_AFTER);
    if (!v && !onTheWay && photoFits(e) && askAt <= now && now < after(askAt, GRACE)) {
      const [taken] = await ctx.db.select({ id: photoRecords.id }).from(photoRecords)
        .where(and(eq(photoRecords.elderId, elder.id), gte(photoRecords.createdAt, began), lte(photoRecords.createdAt, now))).limit(1);
      if (!taken) out.push({
        dedupeKey: `photo:${key}`, kind: "photo_ask", refId: e.id, title: "要不要拍一張？", scheduledFor: askAt, until: after(askAt, GRACE), needsResponse: true,
        speech: `${nick}，${e.title}，要不要拍一張照片留作紀念？想拍，請跟我說「好」。`, lines: [{ label: "活動", value: e.title }],
      });
    }
    /* 出門提醒：計畫算得晚也會立刻補提醒，直到行程開始 */
    if (plan?.departAt && !onTheWay) {
      const how = plan.mode === "family" ? `家人會來接您，路上大約${spokenMinutes(plan.minutes)}。` : `${MODE_LABEL[plan.mode]}大約${spokenMinutes(plan.minutes)}。`;
      out.push({
        dedupeKey: `departure:${key}`, kind: "departure", refId: e.id, title: `去${plan.destinationName}`, scheduledFor: plan.departAt, until: at, needsResponse: true,
        speech: `${nick}，該出門囉！${t}要到${plan.destinationName}，${how}準備好了，請跟我說「好」。`,
        lines: [
          { label: "要去", value: plan.destinationName }, { label: "幾點到", value: t }, { label: "怎麼去", value: plan.summary },
          ...(v?.bring.length ? [{ label: "要帶", value: v.bring.join("、") }] : []),
        ],
      });
    }
  }

  /* 07:02 念今天的行程 */
  const todays = rows.filter((r) => r.e.date === today);
  const briefAt = twDateTime(today, BRIEF_TIME);
  const list = todays.map(({ e }) => `${e.time ? spokenTime(e.time) : "今天"}，${e.title}`);
  out.push({
    dedupeKey: `brief:${today}`, kind: "daily_brief", refId: null, title: "今天的行程", scheduledFor: briefAt, until: after(briefAt, 30 * MINUTE), needsResponse: false,
    speech: `${nick}早安。今天是${longDate(today)}。${list.length ? `今天有${list.length}件事。${list.join("。")}。` : "今天沒有安排行程，可以輕鬆過。"}`,
    lines: todays.length ? todays.map(({ e }) => ({ label: e.time ?? "今天", value: e.title })) : [{ label: "今天", value: "沒有安排行程" }],
  });
  return out;
}

async function enqueueDue(ctx: Ctx, elder: Elder, lastTick: Date) {
  const now = ctx.clock.now();
  for (const d of await dueItems(ctx, elder)) {
    const { until, ...o } = d;
    if (o.scheduledFor <= now && now < until) {
      if ((await enqueue(ctx, elder.id, o)) && o.kind === "departure") {
        await notifyFamily(ctx, elder.id, { severity: "info", title: `提醒出門：${o.title}`, body: o.lines.map((l) => `${l.label} ${l.value}`).join("，"), refType: "departure", refId: o.refId });
      }
      continue;
    }
    // 米莫沒開機而錯過：不補播，但一定要讓照護者知道。喝水、拍照少問一次沒關係，不用通知
    if (o.needsResponse && !GENTLE.has(o.kind) && until <= now && until > lastTick) {
      const [missed] = await ctx.db
        .insert(occurrences)
        .values({ ...o, elderId: elder.id, priority: 9, status: "no_response", via: "system" })
        .onConflictDoNothing({ target: [occurrences.elderId, occurrences.dedupeKey] })
        .returning();
      if (!missed) continue;
      const table = o.kind === "medication" ? medicationLogs : o.kind === "meal" ? mealLogs : null;
      if (table) await ctx.db.insert(table).values({ elderId: elder.id, occurrenceId: missed.id, title: o.title, status: "no_response", createdAt: now });
      await notifyFamily(ctx, elder.id, { severity: "warning", title: `沒有提醒到：${o.title}`, body: `${twTime(o.scheduledFor)} 米莫沒有開機，這次提醒沒有播放，請幫忙確認。`, refType: "occurrence", refId: missed.id });
    }
  }
}

/* ---------- 電量與回充 ---------- */
const warnedOnTrip = new WeakSet<object>();

async function robotFor(ctx: Ctx, elder: Elder) {
  const known = ctx.robots.get(elder.id);
  if (known) return known;
  const [saved] = await ctx.db.select().from(deviceStatus).where(eq(deviceStatus.elderId, elder.id));
  const robot = new MockRobot(() => ctx.clock.now(), saved?.battery ?? 86, saved?.dock ?? "undocked");
  ctx.robots.set(elder.id, robot);
  robot.onDockState((s) => {
    const full = robot.battery >= 100;
    const message = { returning: "往充電座移動", charging: "已回到充電座，開始充電", undocked: full ? "充電完成" : "離開充電座", failed: "找不到充電座，回充失敗" }[s];
    const say = { returning: null, charging: "我回到充電座了，正在充電。", undocked: full ? "我充飽電了，謝謝您等我。" : null, failed: "我找不到充電座，請家人來幫忙。" }[s];
    void (async () => {
      await deviceLog(ctx, elder.id, Math.round(robot.battery), message);
      if (say) ctx.bus.publish(elder.id, "elder", { type: "say", text: say });
      if (s === "failed") await notifyFamily(ctx, elder.id, { severity: "warning", title: "米莫回充失敗", body: "請幫忙把米莫放回充電座。", refType: "device", refId: null });
    })().catch((err) => ctx.log.error({ err }, "寫入電量紀錄失敗"));
  });
  return robot;
}
export async function deviceLog(ctx: Ctx, elderId: string, battery: number, message: string) {
  await ctx.db.insert(deviceLogs).values({ elderId, battery, message, createdAt: ctx.clock.now() });
  ctx.bus.changed(elderId, "device");
}

async function checkBattery(ctx: Ctx, elder: Elder) {
  const robot = await robotFor(ctx, elder);
  const battery = await robot.getBattery();
  const dock = robot instanceof MockRobot ? robot.state : "undocked";
  const [prev] = await ctx.db.select().from(deviceStatus).where(eq(deviceStatus.elderId, elder.id));
  if (!prev || prev.battery !== battery || prev.dock !== dock) {
    const row = { elderId: elder.id, battery, dock, updatedAt: ctx.clock.now() };
    await ctx.db.insert(deviceStatus).values(row).onConflictDoUpdate({ target: deviceStatus.elderId, set: row });
    ctx.bus.changed(elder.id, "device");
  }
  if (battery > LOW_BATTERY) return void warnedOnTrip.delete(robot);
  if (dock !== "undocked") return;
  // 正在外面帶路時不能丟下長者回去充電；行程結束後下一輪就會回充
  if (await activeTrip(ctx, elder.id)) {
    if (warnedOnTrip.has(robot)) return;
    warnedOnTrip.add(robot);
    await deviceLog(ctx, elder.id, battery, `外出中電量剩 ${battery}%，先不回充`);
    ctx.bus.publish(elder.id, "elder", { type: "say", text: "我的電快用完了。我跟家人說一聲，我們繼續走。" });
    await notifyFamily(ctx, elder.id, { severity: "warning", title: "外出中電量不足", body: `米莫正在帶路，電量剩 ${battery}%，可能會中斷。`, refType: "device", refId: null });
    return;
  }
  await deviceLog(ctx, elder.id, battery, `電量剩 ${battery}%，準備回去充電`);
  ctx.bus.publish(elder.id, "elder", { type: "say", text: "我的電快用完了，我先去充電，等一下就回來陪您。" });
  await robot.returnToDock();
}

/* ---------- 每日工作 ---------- */
async function dailyJobs(ctx: Ctx, elder: Elder) {
  const now = ctx.clock.now();
  const today = twDate(now);
  const find = async (date: string) => (await ctx.db.select({ at: dailyReports.createdAt }).from(dailyReports).where(and(eq(dailyReports.elderId, elder.id), eq(dailyReports.date, date))))[0];
  if (now >= twDateTime(today, REPORT_TIME) && !(await find(today))) {
    const report = await buildReport(ctx, elder.id, today);
    ctx.bus.changed(elder.id, "reports");
    await notifyFamily(ctx, elder.id, { severity: "info", title: "今天的報告好了", body: reportText(elder.nickname, report, await chatPoints(ctx, elder.id, today)), refType: "report", refId: report.id });
  }
  // 20:00 之後還會有晚間用藥，隔天補成完整版
  const yesterday = await find(addDays(today, -1));
  if (yesterday && yesterday.at < twDateTime(today, "00:00")) await buildReport(ctx, elder.id, addDays(today, -1));
}

async function nightlyCleanup(ctx: Ctx) {
  const now = ctx.clock.now();
  const today = twDate(now);
  if (now < twDateTime(today, "03:00") || (await getState(ctx, "cleanup")) === today) return;
  await setState(ctx, "cleanup", today);
  const all = await ctx.db.select().from(elders);
  for (const e of all) {
    const n = await deleteLocations(ctx, e.id, new Date(now.getTime() - e.locationRetentionDays * DAY));
    if (n) ctx.log.info({ elderId: e.id, count: n }, "已刪除過期的位置紀錄");
  }
  // 登入期限用真實時間計算（見 auth.ts），示範工具把時鐘快轉時不能把大家登出
  await ctx.db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  await ctx.db.delete(mapsCache).where(lt(mapsCache.expiresAt, now));
  await ctx.db.delete(routePlans).where(lt(routePlans.date, addDays(today, -30)));
  await deleteExpired(ctx, now);
  await refreshGeocodes(ctx);
}

/** 依 RETENTION_DAYS 刪除過期資料。聊天重點跟著聊天紀錄一起刪（外鍵 cascade） */
export async function deleteExpired(ctx: Ctx, now: Date) {
  const today = twDate(now);
  const chatCut = twDateTime(addDays(today, -RETENTION_DAYS.chats), "00:00");
  const gone = await ctx.db.delete(chats).where(lt(chats.startedAt, chatCut)).returning({ id: chats.id });
  const reports = await ctx.db.delete(dailyReports).where(lt(dailyReports.date, addDays(today, -RETENTION_DAYS.reports))).returning({ id: dailyReports.id });
  const metrics = await ctx.db.delete(chatMetrics).where(lt(chatMetrics.date, addDays(today, -RETENTION_DAYS.chatMetrics))).returning({ id: chatMetrics.id });
  if (gone.length || reports.length || metrics.length) ctx.log.info({ chats: gone.length, reports: reports.length, metrics: metrics.length }, "已刪除超過保存期限的資料");
}

/** Google 條款只允許暫存經緯度 30 天（placeId 不限），所以到期前重新取得 */
async function refreshGeocodes(ctx: Ctx) {
  if (ctx.mapsProvider.simulated) return;
  const old = await ctx.db.select().from(places).where(and(isNotNull(places.googlePlaceId), lt(places.geocodedAt, new Date(ctx.clock.now().getTime() - 29 * DAY))));
  for (const p of old) {
    try {
      const g = await maps.details(ctx, p.googlePlaceId!, crypto.randomUUID());
      await ctx.db.update(places).set({ lat: g.lat, lng: g.lng, geocodedAt: ctx.clock.now() }).where(eq(places.id, p.id));
    } catch {
      return; // 額度或網路問題，明天再試
    }
  }
}

async function getState(ctx: Ctx, key: string) {
  return (await ctx.db.select().from(systemState).where(eq(systemState.key, key)))[0]?.value ?? null;
}
async function setState(ctx: Ctx, key: string, value: string) {
  await ctx.db.insert(systemState).values({ key, value }).onConflictDoUpdate({ target: systemState.key, set: { value } });
}

/* ---------- 主迴圈 ---------- */
export class Scheduler {
  #timer: NodeJS.Timeout | null = null;
  #running: Promise<void> | null = null;
  constructor(private ctx: Ctx) {}

  start(everyMs = 1000) {
    this.#timer = setInterval(() => void this.tick().catch((err) => this.ctx.log.error({ err }, "排程失敗")), everyMs);
  }
  async stop() {
    if (this.#timer) clearInterval(this.#timer);
    await this.#running?.catch(() => {});
  }
  /** 示範與測試用：跳到某個時間，中間的提醒視為不存在，不會一次湧出來 */
  async jumpTo(at: Date) {
    await this.#running?.catch(() => {});
    this.ctx.clock.jumpTo(at);
    await setState(this.ctx, "lastTick", at.toISOString());
    // 上個時間點還沒處理完的提醒不帶過去
    await this.ctx.db.update(occurrences).set({ status: "done", via: "system" }).where(inArray(occurrences.status, ["pending", "queued"]));
    // 往回跳時，那個時間之後的提醒還沒發生，刪掉才能再示範一次
    await this.ctx.db.delete(occurrences).where(and(eq(occurrences.elderId, DEMO.elderId), gte(occurrences.scheduledFor, at)));
    this.ctx.bus.broadcast({ type: "clock", now: this.ctx.clock.now().toISOString() });
  }
  tick(): Promise<void> {
    this.#running ??= this.#run().finally(() => (this.#running = null));
    return this.#running;
  }
  async #run() {
    const { ctx } = this;
    const now = ctx.clock.now();
    const last = await getState(ctx, "lastTick");
    const lastTick = last ? new Date(last) : now;
    let ok = true;
    for (const elder of await ctx.db.select().from(elders)) {
      // 一位長者出錯不影響其他人；每個步驟也各自獨立
      for (const step of [
        () => ensurePlans(ctx, elder),
        () => enqueueDue(ctx, elder, lastTick),
        () => expire(ctx, elder.id),
        () => dispatch(ctx, elder.id),
        () => checkBattery(ctx, elder),
        () => dailyJobs(ctx, elder),
        () => closeIdleChats(ctx, elder),
        () => closeStaleTrips(ctx, elder.id),
      ]) {
        try {
          await step();
        } catch (err) {
          ok = false;
          ctx.log.error({ err, elderId: elder.id }, "排程步驟失敗");
        }
      }
    }
    await nightlyCleanup(ctx);
    // 有步驟失敗時不前進，下一輪仍會檢查這段時間有沒有漏掉的提醒
    if (ok) await setState(ctx, "lastTick", now.toISOString());
  }
}
