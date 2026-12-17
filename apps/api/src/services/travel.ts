import {
  distanceMeters, estimateMinutes, googleMapsAppUrl, MINUTE, MODE_LABEL, placeMapUrl, suggestDeparture, twDate, twDateTime, twTime,
  type LatLng, type NavStep, type TravelMode,
} from "@memo/shared";
import { and, asc, eq, gte, isNotNull, or } from "drizzle-orm";
import type { RouteResult } from "../adapters/maps.ts";
import { calendarEvents, elders, places, routePlans } from "../db/schema.ts";
import type { Ctx } from "./context.ts";
import { maps, MapsUnavailable } from "./maps.ts";

export type Place = typeof places.$inferSelect;
export type Event = typeof calendarEvents.$inferSelect;
export type Elder = typeof elders.$inferSelect;
export type Plan = typeof routePlans.$inferSelect;

export const PLAN_TIME = "07:00";
const TRANSIT_REFRESH_WINDOW = 60 * MINUTE;
const TRANSIT_REFRESH_EVERY = 10 * MINUTE;

export const coords = (p: { lat: number | null; lng: number | null } | null | undefined): LatLng | null =>
  p && p.lat !== null && p.lng !== null ? { lat: p.lat, lng: p.lng } : null;

export async function homeOf(ctx: Ctx, elderId: string): Promise<Place | null> {
  const [home] = await ctx.db.select().from(places).where(and(eq(places.elderId, elderId), eq(places.type, "home"))).limit(1);
  return home ?? null;
}

/** 家屬寫的走法優先；沒有才用地圖路線 */
export function mergeSteps(place: Place | null, route: RouteResult | null, useFamily = true): NavStep[] {
  if (useFamily && place?.directions.length) {
    return place.directions.map((d) => ({ text: d.text, source: "family", end: coords(d) }));
  }
  return route?.steps ?? [];
}

export interface Destination {
  name: string;
  address: string;
  position: LatLng | null;
  place: Place | null;
  mode: TravelMode;
}

export async function destinationOf(ctx: Ctx, event: Event): Promise<Destination | null> {
  if (event.placeId) {
    const [place] = await ctx.db.select().from(places).where(eq(places.id, event.placeId));
    if (place) return { name: place.name, address: place.address, position: coords(place), place, mode: place.mode };
  }
  if (!event.address) return null;
  const geo = await maps.geocode(ctx, event.address).catch((err) => {
    if (err instanceof MapsUnavailable) return null;
    throw err;
  });
  return { name: event.title, address: event.address, position: geo, place: null, mode: "walk" };
}

export async function routeOrNull(ctx: Ctx, from: LatLng | null, to: LatLng | null, mode: TravelMode, arriveBy: Date | null) {
  if (!from || !to) return null;
  try {
    return await maps.route(ctx, { from, to, mode, arriveBy });
  } catch (err) {
    if (err instanceof MapsUnavailable) return null;
    throw err;
  }
}

const SOURCE_NOTE = { maps: "地圖估算", family: "家人估的時間", distance: "依距離粗估", default: "先抓 30 分鐘" } as const;

export async function buildPlan(ctx: Ctx, elder: Elder, event: Event): Promise<Plan | null> {
  const dest = await destinationOf(ctx, event);
  if (!dest) return null;
  const now = ctx.clock.now();
  const eventAt = event.time ? twDateTime(event.date, event.time) : null;
  const from = coords(await homeOf(ctx, elder.id));
  const route = await routeOrNull(ctx, from, dest.position, dest.mode, eventAt && eventAt > now ? eventAt : null);
  const { minutes, source } = estimateMinutes({
    mode: dest.mode,
    mapsMinutes: route?.minutes ?? null,
    familyMinutes: dest.place?.estimatedMinutes ?? null,
    straightMeters: from && dest.position ? distanceMeters(from, dest.position) : null,
    walkPaceFactor: elder.walkPaceFactor,
  });
  const values = {
    elderId: elder.id, eventId: event.id, date: event.date, destinationName: dest.name, destination: dest.position, address: dest.address,
    mode: dest.mode, eventAt, minutes, bufferMinutes: elder.bufferMinutes, source,
    departAt: eventAt && suggestDeparture(eventAt, minutes, elder.bufferMinutes),
    summary: `${MODE_LABEL[dest.mode]}大約 ${minutes} 分鐘（${SOURCE_NOTE[source]}）`,
    steps: mergeSteps(dest.place, route), path: route?.path ?? [], warnings: route?.warnings ?? [], cachedAt: now,
  };
  const [plan] = await ctx.db.insert(routePlans).values(values).onConflictDoUpdate({ target: routePlans.eventId, set: values }).returning();
  return plan!;
}

/**
 * 確保今天的行程都有計畫。每天 07:00 統一重算；清晨的行程提早三小時算，避免來不及。
 * force 用於長者主動打開「今天怎麼去」。
 */
export async function ensurePlans(ctx: Ctx, elder: Elder, force = false): Promise<void> {
  const now = ctx.clock.now();
  const today = twDate(now);
  const planAt = twDateTime(today, PLAN_TIME);
  const rows = await ctx.db
    .select({ event: calendarEvents, plan: routePlans })
    .from(calendarEvents)
    .leftJoin(routePlans, eq(routePlans.eventId, calendarEvents.id))
    .where(and(eq(calendarEvents.elderId, elder.id), eq(calendarEvents.date, today), or(isNotNull(calendarEvents.placeId), isNotNull(calendarEvents.address))));

  let changed = false;
  for (const { event, plan } of rows) {
    const eventAt = event.time ? twDateTime(event.date, event.time) : null;
    const early = eventAt !== null && now.getTime() >= eventAt.getTime() - 180 * MINUTE;
    const missing = !plan && (force || now >= planAt || early);
    const stale = plan !== null && now >= planAt && plan.cachedAt < planAt;
    const upcoming = eventAt === null || eventAt > now;
    const liveTransit =
      plan?.mode === "transit" && plan.departAt !== null && upcoming &&
      now.getTime() >= plan.departAt.getTime() - TRANSIT_REFRESH_WINDOW && now < plan.departAt &&
      now.getTime() - plan.cachedAt.getTime() >= TRANSIT_REFRESH_EVERY;
    if (missing || (upcoming && (stale || liveTransit))) {
      changed = (await buildPlan(ctx, elder, event)) !== null || changed;
    }
  }
  if (changed) ctx.bus.changed(elder.id, "plans");
}

/** 行程、地點或長者設定改變後，丟掉舊計畫，下一次排程會立刻重算 */
export async function invalidatePlans(ctx: Ctx, elderId: string): Promise<void> {
  await ctx.db.delete(routePlans).where(and(eq(routePlans.elderId, elderId), gte(routePlans.date, twDate(ctx.clock.now()))));
  ctx.bus.changed(elderId, "plans");
}

export async function todayPlans(ctx: Ctx, elder: Elder) {
  await ensurePlans(ctx, elder, true);
  const rows = await ctx.db
    .select({ plan: routePlans, event: calendarEvents, place: places })
    .from(routePlans)
    .innerJoin(calendarEvents, eq(routePlans.eventId, calendarEvents.id))
    .leftJoin(places, eq(places.id, calendarEvents.placeId))
    .where(and(eq(routePlans.elderId, elder.id), eq(routePlans.date, twDate(ctx.clock.now()))))
    .orderBy(asc(routePlans.eventAt));
  return rows.map(({ plan, event, place }) => ({
    id: plan.id, eventId: event.id, title: event.title, time: event.time, note: event.note,
    destinationName: plan.destinationName, address: plan.address, mode: plan.mode, minutes: plan.minutes,
    departTime: plan.departAt && twTime(plan.departAt), summary: plan.summary, source: plan.source,
    // 路線與目的地一併給前端，斷網時才能用快取帶路
    mapUrl: place ? placeMapUrl(place) : googleMapsAppUrl(plan.destination, [plan.destinationName, plan.address].filter(Boolean).join(" "), plan.mode),
    steps: plan.steps, path: plan.path, destination: plan.destination, past: plan.eventAt !== null && plan.eventAt < ctx.clock.now(),
  }));
}
