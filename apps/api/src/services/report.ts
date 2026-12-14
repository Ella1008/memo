import { longDate, MODE_LABEL, MOOD_LABEL, SOS_LABEL, twDateTime, twTime, DAY } from "@memo/shared";
import { and, asc, eq, gte, inArray, lt } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import {
  calendarEvents, chats, dailyReports, deviceLogs, healthReports, interactionLogs, mealLogs, medicationLogs, moodLogs,
  occurrences, photoRecords, sosEvents, tripLogs, trips, visitInfos,
} from "../db/schema.ts";
import type { Ctx } from "./context.ts";

const LOG_STATUS = { done: "完成", later: "延後", unsure: "不確定", no_response: "未回應" } as const;
const OCC_STATUS = { queued: "等待中", pending: "等待回應", done: "已回應", later: "延後", unsure: "有疑慮", companion: "請家人陪", no_response: "未回應" } as const;

/** 只彙整、不存檔 */
export async function composeReport(ctx: Ctx, elderId: string, date: string) {
  const from = twDateTime(date, "00:00");
  const to = new Date(from.getTime() + DAY);
  const day = (elder: AnyPgColumn, at: AnyPgColumn) => and(eq(elder, elderId), gte(at, from), lt(at, to));
  const { db } = ctx;

  const [meds, meals, visits, moods, health, acts, chatRows, photos, sos, device, occ, tripRows] = await Promise.all([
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
  ]);
  const logs = tripRows.length ? await db.select().from(tripLogs).where(inArray(tripLogs.tripId, tripRows.map((t) => t.id))).orderBy(asc(tripLogs.createdAt)) : [];
  const count = (type: string) => acts.filter((a) => a.type === type).length;

  const sections = [
    { title: "用藥", items: meds.map((m) => `${twTime(m.createdAt)} ${m.title}：${LOG_STATUS[m.status]}`) },
    { title: "用餐", items: meals.map((m) => `${twTime(m.createdAt)} ${m.title}：${LOG_STATUS[m.status]}`) },
    { title: "回診", items: visits.map(({ calendar_events: e, visit_infos: v }) => `${e.time ?? ""} ${v.hospital} ${v.department} ${v.room}`.trim()) },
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
    { title: "主動提醒", items: occ.filter((o) => o.needsResponse).map((o) => `${twTime(o.firedAt!)} ${o.title}：${OCC_STATUS[o.status]}`) },
    { title: "電量", items: device.map((d) => `${twTime(d.createdAt)} ${d.message}`) },
  ].map((s) => ({ ...s, items: s.items.length ? s.items : ["沒有紀錄"] }));

  return { elderId, date, sections, createdAt: ctx.clock.now() };
}

export async function buildReport(ctx: Ctx, elderId: string, date: string) {
  const values = await composeReport(ctx, elderId, date);
  const [report] = await ctx.db.insert(dailyReports).values(values).onConflictDoUpdate({ target: [dailyReports.elderId, dailyReports.date], set: values }).returning();
  return report!;
}

export function reportText(name: string, r: { date: string; sections: { title: string; items: string[] }[] }): string {
  return [`${name}的一天　${longDate(r.date)}`, ...r.sections.map((s) => `\n【${s.title}】\n${s.items.join("\n")}`)].join("\n");
}
