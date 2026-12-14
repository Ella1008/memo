import {
  distanceMeters, estimateMinutes, MINUTE, looksLikePlace, PLACE_TYPE_LABEL, spokenTime, twDate, twDateTime,
  type Candidate, type DestinationResult, type LatLng,
} from "@memo/shared";
import { and, asc, desc, eq, inArray, isNotNull, lt, or } from "drizzle-orm";
import { calendarEvents, elders, interactionLogs, locationPoints, places, tripLogs, trips } from "../db/schema.ts";
import { hasConsent } from "./consent.ts";
import { withAi, type Ctx } from "./context.ts";
import { AppError, notFound } from "./errors.ts";
import { maps, MapsUnavailable } from "./maps.ts";
import { notifyFamily } from "./notifications.ts";
import { coords, destinationOf, homeOf, mergeSteps, routeOrNull, type Elder } from "./travel.ts";

type Trip = typeof trips.$inferSelect;
type Target =
  | { kind: "place"; placeId: string }
  | { kind: "event"; eventId: string }
  | { kind: "search"; name: string; address: string; lat: number; lng: number };

const REPLAN_COOLDOWN_MS = 15_000;
/** 離家多遠以內，家屬寫的「從家裡出發」走法才適用 */
const NEAR_HOME_METERS = 250;

export async function candidatesFor(ctx: Ctx, elderId: string): Promise<Candidate[]> {
  const [ps, es] = await Promise.all([
    ctx.db.select().from(places).where(eq(places.elderId, elderId)),
    ctx.db
      .select()
      .from(calendarEvents)
      .where(and(eq(calendarEvents.elderId, elderId), eq(calendarEvents.date, twDate(ctx.clock.now())), or(isNotNull(calendarEvents.placeId), isNotNull(calendarEvents.address)))),
  ]);
  const byId = new Map(ps.map((p) => [p.id, p]));
  // 已經過去一小時以上的約不再影響判斷，否則下午說「看醫生」會說成早上的約
  const cutoff = ctx.clock.now().getTime() - 60 * MINUTE;
  const live = es.filter((e) => !e.time || twDateTime(e.date, e.time).getTime() > cutoff);
  return [
    ...ps.map((p) => ({ key: `place:${p.id}`, name: p.name, type: p.type, hints: [], eventTime: null, placeId: p.id })),
    ...live.map((e) => {
      const p = e.placeId ? byId.get(e.placeId) : undefined;
      const fallbackType = { visit: "hospital", community: "community", meal: "restaurant", friend: "friend", other: "other" } as const;
      return { key: `event:${e.id}`, name: p?.name ?? e.title, type: p?.type ?? fallbackType[e.type], hints: [e.title], eventTime: e.time ?? "", placeId: e.placeId };
    }),
  ];
}

export interface TripOption {
  target: Target;
  name: string;
  detail: string;
}
export type AskResult =
  | { status: "confirm"; trip: ReturnType<typeof tripView>; say: string }
  | { status: "choose"; options: TripOption[]; say: string }
  | { status: "not_found" | "not_navigation"; say: string };

export async function askDestination(ctx: Ctx, elder: Elder, text: string): Promise<AskResult> {
  const candidates = await candidatesFor(ctx, elder.id);
  const { value: result } = await withAi(ctx, (ai) => ai.destination(text, candidates));
  await ctx.db.insert(interactionLogs).values({ elderId: elder.id, type: "voice_destination", detail: result.status, createdAt: ctx.clock.now() });
  return toAskResult(ctx, elder, result, candidates);
}

function toTarget(key: string): Target {
  const [kind, id = ""] = key.split(/:(.*)/s);
  return kind === "event" ? { kind: "event", eventId: id } : { kind: "place", placeId: id };
}

async function toAskResult(ctx: Ctx, elder: Elder, r: DestinationResult, candidates: Candidate[]): Promise<AskResult> {
  if (r.status === "not_navigation") return { status: "not_navigation", say: "您想去哪裡呢？可以跟我說，或按下面的按鈕。" };
  if (r.status === "matched") {
    const trip = await createTrip(ctx, elder, toTarget(r.key));
    return { status: "confirm", trip: tripView(trip), say: confirmQuestion(trip, candidates.find((c) => c.key === r.key)?.eventTime ?? null) };
  }
  if (r.status === "ambiguous") {
    const options = r.keys.flatMap((key) => {
      const c = candidates.find((x) => x.key === key);
      return c ? [{ target: toTarget(key), name: c.name, detail: c.eventTime ? `今天${spokenTime(c.eventTime)}` : PLACE_TYPE_LABEL[c.type] }] : [];
    });
    return { status: "choose", options, say: `您要去哪一個？${options.map((o) => o.name).join("，還是")}？` };
  }
  // 清單裡沒有，而且聽起來是場所時，才到地圖上找候選
  if (looksLikePlace(r.query)) {
    const near = coords(await homeOf(ctx, elder.id));
    try {
      const found = (await maps.search(ctx, r.query, near)).filter((p) => !near || distanceMeters(near, p) < 30_000);
      if (found.length) {
        return {
          status: "choose",
          options: found.slice(0, 3).map((p) => ({ target: { kind: "search", name: p.name, address: p.address, lat: p.lat, lng: p.lng }, name: p.name, detail: p.address })),
          say: "我在地圖上找到這些地方，是哪一個呢？",
        };
      }
    } catch (err) {
      if (!(err instanceof MapsUnavailable)) throw err;
    }
  }
  return { status: "not_found", say: "我沒有找到這個地方。請再說一次，或按下面的按鈕。" };
}

const confirmQuestion = (t: Trip, time: string | null) => `您是要去${t.destinationName}嗎？${time ? `今天${spokenTime(time)}有約。` : ""}`;

/** 先建立「待確認」的行程，長者說「是」之後才會開始 */
export async function createTrip(ctx: Ctx, elder: Elder, target: Target): Promise<Trip> {
  const now = ctx.clock.now();
  const base = { elderId: elder.id, status: "awaiting_confirm" as const, steps: [], path: [], warnings: [], createdAt: now };
  let values: typeof trips.$inferInsert;
  if (target.kind === "place") {
    const [p] = await ctx.db.select().from(places).where(and(eq(places.id, target.placeId), eq(places.elderId, elder.id)));
    if (!p) throw notFound("這個地點");
    values = { ...base, placeId: p.id, destinationName: p.name, destination: coords(p), address: p.address, mode: p.mode };
  } else if (target.kind === "event") {
    const [e] = await ctx.db.select().from(calendarEvents).where(and(eq(calendarEvents.id, target.eventId), eq(calendarEvents.elderId, elder.id)));
    const d = e && (await destinationOf(ctx, e));
    if (!e || !d) throw notFound("這個行程的地點");
    values = { ...base, eventId: e.id, placeId: e.placeId, destinationName: d.name, destination: d.position, address: d.address, mode: d.mode };
  } else {
    values = { ...base, destinationName: target.name, destination: { lat: target.lat, lng: target.lng }, address: target.address, mode: "walk" };
  }
  const [trip] = await ctx.db.insert(trips).values(values).returning();
  return trip!;
}

export async function getTrip(ctx: Ctx, elderId: string, id: string): Promise<Trip> {
  const [t] = await ctx.db.select().from(trips).where(and(eq(trips.id, id), eq(trips.elderId, elderId)));
  if (!t) throw notFound("這趟行程");
  return t;
}

export const tripView = (t: Trip) => ({
  id: t.id, destinationName: t.destinationName, destination: t.destination, address: t.address, mode: t.mode, status: t.status,
  steps: t.steps, path: t.path, warnings: t.warnings, minutes: t.minutes, currentStep: t.currentStep, replans: t.replans,
});
export type TripView = ReturnType<typeof tripView>;

const log = (ctx: Ctx, t: Trip, type: typeof tripLogs.$inferInsert.type, detail = "") =>
  ctx.db.insert(tripLogs).values({ elderId: t.elderId, tripId: t.id, type, detail, createdAt: ctx.clock.now() });

async function patch(ctx: Ctx, t: Trip, set: Partial<Trip>): Promise<Trip> {
  const [next] = await ctx.db.update(trips).set(set).where(eq(trips.id, t.id)).returning();
  ctx.bus.changed(t.elderId, "trips");
  return next!;
}

/** 長者說「是」：算路線並開始帶路 */
export async function startTrip(ctx: Ctx, elder: Elder, id: string, position: LatLng | null): Promise<Trip> {
  const t = await getTrip(ctx, elder.id, id);
  if (t.status !== "awaiting_confirm") throw new AppError(409, "這趟行程已經開始或結束了", "bad_state");

  // 同時只會有一趟導航，避免兩邊都在記錄位置
  const active = await ctx.db.select().from(trips).where(and(eq(trips.elderId, elder.id), eq(trips.status, "navigating")));
  for (const a of active) await finishTrip(ctx, elder.id, a.id, "stopped");

  const home = coords(await homeOf(ctx, elder.id));
  const from = position ?? home;
  const [place] = t.placeId ? await ctx.db.select().from(places).where(eq(places.id, t.placeId)) : [];
  const route = await routeOrNull(ctx, from, t.destination, t.mode, null);
  const fromHome = place?.type === "home" || !position || !home || distanceMeters(position, home) <= NEAR_HOME_METERS;
  // 家屬估的時間是從家裡算的；從家裡出發時，用和「今天怎麼去」相同的規則，兩邊才不會說不同的時間
  const familyMinutes = fromHome ? (place?.estimatedMinutes ?? null) : null;
  const next = await patch(ctx, t, {
    status: "navigating", startedAt: ctx.clock.now(), steps: mergeSteps(place ?? null, route, fromHome), path: route?.path ?? [], warnings: route?.warnings ?? [],
    minutes: route || familyMinutes ? estimateMinutes({ mode: t.mode, mapsMinutes: route?.minutes ?? null, familyMinutes, straightMeters: null, walkPaceFactor: elder.walkPaceFactor }).minutes : null,
  });
  await log(ctx, t, "departed", `出發前往${t.destinationName}`);
  if (t.destination) await robotLead(ctx, elder.id, t.destination);
  return next;
}

async function robotLead(ctx: Ctx, elderId: string, to: LatLng) {
  const r = await ctx.robots.get(elderId)?.leadTo(to);
  if (r && !r.accepted) ctx.log.info({ reason: r.reason }, "leadTo 未執行");
}

export async function replanTrip(ctx: Ctx, elder: Elder, id: string, position: LatLng): Promise<{ trip: Trip; ok: boolean; say: string }> {
  const t = await getTrip(ctx, elder.id, id);
  if (t.status !== "navigating") throw new AppError(409, "現在沒有在帶路", "bad_state");
  const now = ctx.clock.now();
  if (t.lastReplanAt && now.getTime() - t.lastReplanAt.getTime() < REPLAN_COOLDOWN_MS) {
    return { trip: t, ok: false, say: "先停一下，站在安全的地方等我。" };
  }
  await log(ctx, t, "off_route", "偏離路線超過 50 公尺");
  const route = await routeOrNull(ctx, position, t.destination, t.mode, null);
  if (!route) {
    await log(ctx, t, "replan_failed", "地圖服務無法重新規劃");
    const trip = await patch(ctx, t, { lastReplanAt: now });
    return { trip, ok: false, say: "好像走到別的路了。先停在安全的地方，我可以幫您聯絡家人。" };
  }
  // 家屬寫的走法是從家裡出發，偏離之後改用地圖路線
  const trip = await patch(ctx, t, {
    steps: route.steps, path: route.path, warnings: route.warnings, currentStep: 0, replans: t.replans + 1, lastReplanAt: now,
    minutes: Math.max(1, Math.ceil(route.minutes * (t.mode === "walk" ? elder.walkPaceFactor : 1))),
  });
  await log(ctx, t, "replanned", `第 ${trip.replans} 次重新規劃`);
  return { trip, ok: true, say: "沒關係，我重新找好路了。" };
}

export async function recordPosition(ctx: Ctx, elderId: string, id: string, p: LatLng & { accuracy: number; step: number }): Promise<void> {
  const t = await getTrip(ctx, elderId, id);
  if (t.status !== "navigating") throw new AppError(409, "只有帶路時才會記錄位置", "bad_state");
  await ctx.db.insert(locationPoints).values({ elderId, tripId: id, lat: p.lat, lng: p.lng, accuracy: p.accuracy, createdAt: ctx.clock.now() });
  if (p.step !== t.currentStep) await ctx.db.update(trips).set({ currentStep: p.step }).where(eq(trips.id, id));
  if (await hasConsent(ctx, elderId, "live_location")) ctx.bus.publish(elderId, "family", { type: "changed", topics: ["live"] });
}

export async function finishTrip(ctx: Ctx, elderId: string, id: string, reason: "arrived" | "stopped"): Promise<Trip> {
  const t = await getTrip(ctx, elderId, id);
  if (t.status === "arrived" || t.status === "stopped") return t;
  const started = t.status === "navigating";
  const next = await patch(ctx, t, { status: reason, endedAt: ctx.clock.now() });
  if (!started) return next; // 還沒開始就取消，不算一趟出門
  await log(ctx, t, reason, reason === "arrived" ? "已抵達（系統判定）" : "停止帶路");
  if (reason === "arrived") {
    await notifyFamily(ctx, elderId, { severity: "info", title: `已抵達${t.destinationName}`, body: "已抵達（系統判定）", refType: "trip", refId: t.id });
  }
  return next;
}

export async function activeTrip(ctx: Ctx, elderId: string): Promise<Trip | null> {
  const [t] = await ctx.db.select().from(trips).where(and(eq(trips.elderId, elderId), eq(trips.status, "navigating"))).orderBy(desc(trips.startedAt)).limit(1);
  return t ?? null;
}

export async function tripHistory(ctx: Ctx, elderId: string, limit = 20) {
  const rows = await ctx.db
    .select()
    .from(trips)
    .where(and(eq(trips.elderId, elderId), inArray(trips.status, ["navigating", "arrived", "stopped"]), isNotNull(trips.startedAt)))
    .orderBy(desc(trips.startedAt))
    .limit(limit);
  const logs = rows.length ? await ctx.db.select().from(tripLogs).where(inArray(tripLogs.tripId, rows.map((r) => r.id))).orderBy(asc(tripLogs.createdAt)) : [];
  return rows.map((r) => ({
    id: r.id, destinationName: r.destinationName, mode: r.mode, status: r.status, startedAt: r.startedAt, endedAt: r.endedAt,
    logs: logs.filter((l) => l.tripId === r.id).map((l) => ({ type: l.type, detail: l.detail, at: l.createdAt })),
  }));
}

/** 六小時沒有結束的帶路視為忘了關，自動停止，不再接受位置 */
export async function closeStaleTrips(ctx: Ctx, elderId: string): Promise<void> {
  const limit = new Date(ctx.clock.now().getTime() - 360 * MINUTE);
  const rows = await ctx.db.select().from(trips).where(and(eq(trips.elderId, elderId), eq(trips.status, "navigating"), lt(trips.startedAt, limit)));
  for (const t of rows) await finishTrip(ctx, elderId, t.id, "stopped");
}

export async function deleteLocations(ctx: Ctx, elderId: string, before?: Date): Promise<number> {
  const rows = await ctx.db
    .delete(locationPoints)
    .where(and(eq(locationPoints.elderId, elderId), before ? lt(locationPoints.createdAt, before) : undefined))
    .returning({ id: locationPoints.id });
  return rows.length;
}

export const loadElder = async (ctx: Ctx, id: string): Promise<Elder> => {
  const [e] = await ctx.db.select().from(elders).where(eq(elders.id, id));
  if (!e) throw notFound("長者資料");
  return e;
};
