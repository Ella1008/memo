import { addDays, placeMapUrl, type ActivityAction, type ActivityRecordInput } from "@memo/shared";
import { and, asc, eq, gte, lt } from "drizzle-orm";
import type { z } from "zod";
import { activityLogs, calendarEvents, places, visitInfos } from "../db/schema.ts";
import { audit } from "./consent.ts";
import type { Ctx } from "./context.ts";
import { notFound } from "./errors.ts";

/** 「稍後提醒」幾分鐘後再叫一次，和提醒的「等一下」一樣 */
export const ACTIVITY_LATER_MINUTES = 10;

export const monthRange = (month: string) => [`${month}-01`, `${addDays(`${month}-28`, 7).slice(0, 7)}-01`] as const;

/** 某個月的活動，連同地點、回診資料與活動紀錄 */
export async function monthActivities(ctx: Ctx, elderId: string, month: string) {
  const [from, to] = monthRange(month);
  const rows = await ctx.db
    .select({ e: calendarEvents, v: visitInfos, p: places, log: activityLogs })
    .from(calendarEvents)
    .leftJoin(visitInfos, eq(visitInfos.eventId, calendarEvents.id))
    .leftJoin(places, eq(places.id, calendarEvents.placeId))
    .leftJoin(activityLogs, eq(activityLogs.eventId, calendarEvents.id))
    .where(and(eq(calendarEvents.elderId, elderId), gte(calendarEvents.date, from), lt(calendarEvents.date, to)))
    .orderBy(asc(calendarEvents.date), asc(calendarEvents.time));
  return rows.map(({ e, v, p, log }) => ({
    id: e.id, title: e.title, type: e.type, date: e.date, time: e.time, note: e.note, place: p?.name ?? null, visit: v,
    mapUrl: p ? placeMapUrl(p) : null,
    category: e.category, bring: v?.bring.length ? v.bring : e.bring, remindMinutes: e.remindMinutes, speech: e.speech,
    record: log
      ? { status: log.status, completedAt: log.completedAt, participation: log.participation, mood: log.mood, checked: log.checked, note: log.note, updatedBy: log.updatedBy, updatedAt: log.updatedAt }
      : null,
  }));
}

async function ownedEvent(ctx: Ctx, elderId: string, eventId: string) {
  const [e] = await ctx.db.select().from(calendarEvents).where(and(eq(calendarEvents.id, eventId), eq(calendarEvents.elderId, elderId)));
  if (!e) throw notFound("這個活動");
  return e;
}
async function upsertLog(ctx: Ctx, elderId: string, eventId: string, set: Partial<typeof activityLogs.$inferInsert> & { updatedBy: "elder" | "family" }) {
  const now = ctx.clock.now();
  const [prev] = await ctx.db.select().from(activityLogs).where(eq(activityLogs.eventId, eventId));
  const row = { status: prev?.status ?? ("pending" as const), ...set, updatedAt: now };
  const [log] = prev
    ? await ctx.db.update(activityLogs).set(row).where(eq(activityLogs.id, prev.id)).returning()
    : await ctx.db.insert(activityLogs).values({ elderId, eventId, ...row }).returning();
  ctx.bus.changed(elderId, "calendar");
  return log!;
}

/** 長者在活動卡片上按的。心情與參與程度只記長者自己選的 */
export async function elderActivity(ctx: Ctx, elderId: string, eventId: string, a: z.infer<typeof ActivityAction>) {
  await ownedEvent(ctx, elderId, eventId);
  const now = ctx.clock.now();
  const set: Partial<typeof activityLogs.$inferInsert> = {};
  if (a.status) {
    set.status = a.status;
    set.completedAt = a.status === "done" ? now : null;
    set.remindAt = a.status === "postponed" ? new Date(now.getTime() + ACTIVITY_LATER_MINUTES * 60_000) : null;
  }
  if (a.participation !== undefined) set.participation = a.participation;
  if (a.mood !== undefined) set.mood = a.mood;
  if (a.checked) set.checked = a.checked;
  return upsertLog(ctx, elderId, eventId, { ...set, updatedBy: "elder" });
}

/** 照護者修改紀錄 */
export async function familyActivity(ctx: Ctx, elderId: string, eventId: string, r: z.infer<typeof ActivityRecordInput>, actor: string) {
  const e = await ownedEvent(ctx, elderId, eventId);
  const [prev] = await ctx.db.select().from(activityLogs).where(eq(activityLogs.eventId, eventId));
  const completedAt = r.status === "done" ? (prev?.completedAt ?? ctx.clock.now()) : null;
  const log = await upsertLog(ctx, elderId, eventId, { ...r, completedAt, remindAt: null, updatedBy: "family" });
  await audit(ctx, elderId, actor, "修改", `活動紀錄：${e.date} ${e.title}`);
  return log;
}
