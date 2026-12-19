import { ACTIVITY_STATUS_LABEL, longDate, MODE_LABEL, MOOD_LABEL, PARTICIPATION_LABEL, SOS_LABEL, twDateTime, twTime, DAY } from "@memo/shared";
import { and, asc, eq, gte, inArray, lt } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import {
  activityLogs, calendarEvents, chats, chatSummaries, elders, type DayOverview, dailyReports, deviceLogs, healthReports, interactionLogs, mealLogs, medicationLogs, moodLogs,
  occurrences, photoRecords, sosEvents, tripLogs, trips, visitInfos,
} from "../db/schema.ts";
import { elderContext } from "./chat.ts";
import { hasConsent } from "./consent.ts";
import { withAi, type Ctx } from "./context.ts";
import { GENTLE } from "./occurrences.ts";
import { WATER_MISSES } from "./occurrences.ts";

const LOG_STATUS = { done: "完成", later: "延後", unsure: "不確定", no_response: "未回應" } as const;
const OCC_STATUS = { queued: "等待中", pending: "等待回應", done: "已回應", later: "延後", unsure: "有疑慮", companion: "請家人陪", no_response: "未回應" } as const;

/**
 * 那一天的聊天重點，例如「10:20 聊到年輕時做裁縫」。null 代表長者沒有同意。
 * 每次都現查、不存進每日報告：撤回同意或滿 30 天刪除後，就不會再出現。
 */
export async function chatPoints(ctx: Ctx, elderId: string, date: string): Promise<string[] | null> {
  if (!(await hasConsent(ctx, elderId, "chat_summary"))) return null;
  const from = twDateTime(date, "00:00");
  const rows = await ctx.db.select({ at: chats.startedAt, summary: chatSummaries.summary }).from(chatSummaries).innerJoin(chats, eq(chats.id, chatSummaries.chatId))
    .where(and(eq(chatSummaries.elderId, elderId), gte(chats.startedAt, from), lt(chats.startedAt, new Date(from.getTime() + DAY)))).orderBy(asc(chats.startedAt));
  return rows.map((r) => `${twTime(r.at)} ${r.summary}`);
}

/** 只彙整、不存檔。useAi 時摘要短文交給 AI 寫，否則用規則組（白天的預覽每次都會重算，不呼叫 AI） */
export async function composeReport(ctx: Ctx, elderId: string, date: string, useAi = false) {
  const from = twDateTime(date, "00:00");
  const to = new Date(from.getTime() + DAY);
  const day = (elder: AnyPgColumn, at: AnyPgColumn) => and(eq(elder, elderId), gte(at, from), lt(at, to));
  const { db } = ctx;

  const [meds, meals, visits, moods, health, acts, chatRows, photos, sos, device, occ, tripRows, events] = await Promise.all([
    db.select().from(medicationLogs).where(day(medicationLogs.elderId, medicationLogs.createdAt)).orderBy(asc(medicationLogs.createdAt)),
    db.select().from(mealLogs).where(day(mealLogs.elderId, mealLogs.createdAt)).orderBy(asc(mealLogs.createdAt)),
    db.select().from(calendarEvents).innerJoin(visitInfos, eq(visitInfos.eventId, calendarEvents.id)).where(and(eq(calendarEvents.elderId, elderId), eq(calendarEvents.date, date))),
    db.select().from(moodLogs).where(day(moodLogs.elderId, moodLogs.createdAt)).orderBy(asc(moodLogs.createdAt)),
    db.select().from(healthReports).where(day(healthReports.elderId, healthReports.createdAt)).orderBy(asc(healthReports.createdAt)),
    db.select().from(interactionLogs).where(day(interactionLogs.elderId, interactionLogs.createdAt)),
    db.select().from(chats).where(day(chats.elderId, chats.startedAt)),
    db.select().from(photoRecords).where(day(photoRecords.elderId, photoRecords.createdAt)),
    db.select().from(sosEvents).where(day(sosEvents.elderId, sosEvents.createdAt)).orderBy(asc(sosEvents.createdAt)),
    db.select().from(deviceLogs).where(day(deviceLogs.elderId, deviceLogs.createdAt)).orderBy(asc(deviceLogs.createdAt)),
    db.select().from(occurrences).where(day(occurrences.elderId, occurrences.firedAt)).orderBy(asc(occurrences.firedAt)),
    db.select().from(trips).where(day(trips.elderId, trips.startedAt)).orderBy(asc(trips.startedAt)),
    db.select({ e: calendarEvents, log: activityLogs }).from(calendarEvents).leftJoin(activityLogs, eq(activityLogs.eventId, calendarEvents.id))
      .where(and(eq(calendarEvents.elderId, elderId), eq(calendarEvents.date, date))).orderBy(asc(calendarEvents.time)),
  ]);
  const activities = events.filter(({ e }) => e.type !== "visit");
  const activityLine = ({ e, log }: (typeof events)[number]) =>
    `${e.time ?? "整天"} ${e.title}：${ACTIVITY_STATUS_LABEL[log?.status ?? "pending"]}${log?.participation ? `，${PARTICIPATION_LABEL[log.participation]}` : ""}${log?.mood ? `，心情${MOOD_LABEL[log.mood]}` : ""}`;
  const logs = tripRows.length ? await db.select().from(tripLogs).where(inArray(tripLogs.tripId, tripRows.map((t) => t.id))).orderBy(asc(tripLogs.createdAt)) : [];
  const count = (type: string) => acts.filter((a) => a.type === type).length;

  // 延後再提醒會多一列，同一次提醒只算一次
  const water = occ.filter((o) => o.kind === "water");
  const waterTotal = new Set(water.map((o) => o.dedupeKey.replace(/#\d+$/, ""))).size;
  const waterDone = water.filter((o) => o.status === "done").length;
  const waterMissed = water.filter((o) => o.status === "no_response").length;
  const WATER_STATUS = { ...OCC_STATUS, done: "說喝了", unsure: "現在不想喝" };

  const sections = [
    { title: "用藥", items: meds.map((m) => `${twTime(m.createdAt)} ${m.title}：${LOG_STATUS[m.status]}`) },
    { title: "用餐", items: meals.map((m) => `${twTime(m.createdAt)} ${m.title}：${LOG_STATUS[m.status]}`) },
    { title: "喝水（長者自己說的）", items: water.map((o) => `${twTime(o.firedAt!)} ${WATER_STATUS[o.status]}`) },
    { title: "回診", items: visits.map(({ calendar_events: e, visit_infos: v }) => `${e.time ?? ""} ${v.hospital} ${v.department} ${v.room}`.trim()) },
    { title: "行事曆活動", items: activities.map(activityLine) },
    { title: "心情", items: moods.map((m) => `${twTime(m.createdAt)} ${MOOD_LABEL[m.mood]}${m.note ? `：${m.note}` : ""}`) },
    { title: "健康回報（長者自己說的）", items: health.map((h) => `${twTime(h.createdAt)} 在做：${h.activity || "沒有說"}；身體：${h.feeling || "沒有說"}`) },
    {
      title: "互動",
      items: [
        chatRows.length && `聊天 ${chatRows.length} 次，共 ${chatRows.reduce((n, c) => n + c.turnCount, 0)} 句`,
        count("memory") && `看老照片 ${count("memory")} 次`,
        count("song") && `聽歌 ${count("song")} 首`,
      ].filter((x): x is string => !!x),
    },
    { title: "拍照", items: photos.length ? [`拍了 ${photos.length} 張`] : [] },
    { title: "求助", items: sos.map((s) => `${twTime(s.createdAt)} ${SOS_LABEL[s.kind]}`) },
    { title: "出門", items: tripRows.map((t) => `${twTime(t.startedAt!)} ${MODE_LABEL[t.mode]}去${t.destinationName}：${logs.filter((l) => l.tripId === t.id).map((l) => `${twTime(l.createdAt)} ${l.detail}`).join("、")}`) },
    { title: "主動提醒", items: occ.filter((o) => o.needsResponse && !GENTLE.has(o.kind)).map((o) => `${twTime(o.firedAt!)} ${o.title}：${OCC_STATUS[o.status]}`) },
    { title: "電量", items: device.map((d) => `${twTime(d.createdAt)} ${d.message}`) },
  ].map((s) => ({ ...s, items: s.items.length ? s.items : ["沒有紀錄"] }));

  /* ---------- 今日摘要：狀況、做了什麼、要留意的事 ---------- */
  const status: string[] = [];
  const lastMood = moods.at(-1);
  if (lastMood) status.push(`心情${MOOD_LABEL[lastMood.mood]}${lastMood.note ? `（說：「${lastMood.note}」）` : ""}`);
  const coughs = chatRows.reduce((n, c) => n + c.coughs, 0);
  if (coughs) status.push(`聊天時咳嗽約 ${coughs} 次`);
  for (const h of health.filter((x) => x.feeling)) status.push(`自己說身體：${h.feeling}`);
  const medsDone = meds.filter((m) => m.status === "done").length;
  if (meds.length) status.push(`用藥 ${medsDone}/${meds.length} 次有回應吃了`);
  const mealsDone = meals.filter((m) => m.status === "done").length;
  if (meals.length) status.push(`用餐 ${mealsDone}/${meals.length} 餐有回應吃了`);

  if (waterTotal) status.push(`喝水 ${waterDone}/${waterTotal} 次有回應喝了`);

  const did: string[] = [];
  for (const { e, log } of activities.filter(({ log }) => log?.status === "done")) did.push(`${e.title}${log?.participation ? `（${PARTICIPATION_LABEL[log.participation]}）` : ""}`);
  if (chatRows.length) did.push(`和米莫聊天 ${chatRows.length} 次`);
  if (count("memory")) did.push(`看老照片 ${count("memory")} 次`);
  if (count("song")) did.push(`聽歌 ${count("song")} 首`);
  if (photos.length) did.push(`拍了 ${photos.length} 張照片`);
  for (const t of tripRows.filter((t) => t.status === "arrived")) did.push(`出門到${t.destinationName}`);
  for (const { calendar_events: e, visit_infos: v } of visits) did.push(`${e.time ?? ""}回診${v.hospital}`.trim());

  const attention: string[] = [];
  for (const x of sos) attention.push(`${twTime(x.createdAt)} 按了求助：${SOS_LABEL[x.kind]}`);
  const chokes = chatRows.reduce((n, c) => n + c.chokes, 0);
  if (chokes) attention.push(`聊天時說自己嗆到 ${chokes} 次`);
  const silent = chatRows.reduce((n, c) => n + c.coughNoAnswer, 0);
  if (silent) attention.push(`連續咳嗽，問是不是嗆到沒有回應 ${silent} 次`);
  for (const o of occ.filter((o) => o.needsResponse && !GENTLE.has(o.kind) && o.status === "no_response")) attention.push(`${twTime(o.firedAt!)} ${o.title}沒有回應`);
  for (const o of occ.filter((o) => !GENTLE.has(o.kind) && o.status === "unsure")) attention.push(`${twTime(o.firedAt!)} ${o.title}回答不確定`);
  if (waterMissed >= WATER_MISSES) attention.push(`喝水提醒有 ${waterMissed} 次沒有回應`);
  for (const { e } of activities.filter(({ log }) => log?.status === "skipped")) attention.push(`${e.title}沒有參加`);
  for (const t of tripRows) if (logs.some((l) => l.tripId === t.id && (l.type === "lost" || l.type === "off_route"))) attention.push(`去${t.destinationName}途中走偏過路線`);
  if (lastMood && (lastMood.mood === "sad" || lastMood.mood === "upset")) attention.push(`心情${MOOD_LABEL[lastMood.mood]}`);

  const [elder] = await db.select().from(elders).where(eq(elders.id, elderId));
  const records = [...attention.map((x) => `要留意：${x}`), ...status.map((x) => `狀況：${x}`), ...did.map((x) => `做了：${x}`)];
  const { value: text, provider } = useAi
    ? await withAi(ctx, (ai) => ai.dailySummary(elderContext(elder!), records))
    : { value: await ctx.aiFallback.dailySummary(elderContext(elder!), records), provider: "mock" as const };
  const overview: DayOverview = { text, provider, status, did, attention };

  return { elderId, date, sections, overview, createdAt: ctx.clock.now() };
}

export async function buildReport(ctx: Ctx, elderId: string, date: string) {
  const values = await composeReport(ctx, elderId, date, true);
  const [report] = await ctx.db.insert(dailyReports).values(values).onConflictDoUpdate({ target: [dailyReports.elderId, dailyReports.date], set: values }).returning();
  return report!;
}

export function reportText(name: string, r: { date: string; sections: { title: string; items: string[] }[]; overview?: DayOverview | null }, points: string[] | null): string {
  const o = r.overview;
  const head = o ? [`\n【今日摘要】\n${o.text}`, o.attention.length ? `要留意：${o.attention.join("；")}` : "", points?.length ? `聊天重點：\n${points.join("\n")}` : ""].filter(Boolean) : [];
  return [`${name}的一天　${longDate(r.date)}`, ...head, ...r.sections.map((s) => `\n【${s.title}】\n${s.items.join("\n")}`)].join("\n");
}
