import { twDate, type LatLng } from "@memo/shared";
import { and, eq, gt, sql } from "drizzle-orm";
import type { GeoPlace, RouteRequest, RouteResult, Suggestion } from "../adapters/maps.ts";
import { mapsCache, mapsUsage } from "../db/schema.ts";
import type { Ctx } from "./context.ts";
import { sha256 } from "./security.ts";

/** 每次呼叫的估計單價（美元），只用來做每日上限；實際費用以 Google 帳單為準 */
const COST = { autocomplete: 0.003, details: 0.017, geocode: 0.005, search: 0.032, route: 0.01 } as const;
type Sku = keyof typeof COST;
const HOUR = 3600_000;

export class MapsUnavailable extends Error {
  constructor(public reason: "budget" | "api", message: string) {
    super(message);
  }
}

export async function mapsSpentToday(ctx: Ctx): Promise<number> {
  const [r] = await ctx.db
    .select({ sum: sql<number>`coalesce(sum(${mapsUsage.costUsd}), 0)` })
    .from(mapsUsage)
    .where(eq(mapsUsage.date, twDate(ctx.clock.now())));
  return Number(r?.sum ?? 0);
}

async function call<T>(ctx: Ctx, sku: Sku, cache: { key: string; ttl: number } | null, fn: () => Promise<T>): Promise<T> {
  const now = ctx.clock.now();
  const key = cache && sha256(`${sku}:${ctx.mapsProvider.simulated}:${cache.key}`);
  if (key) {
    const [hit] = await ctx.db.select().from(mapsCache).where(and(eq(mapsCache.key, key), gt(mapsCache.expiresAt, now)));
    if (hit) return hit.value as T;
  }
  if ((await mapsSpentToday(ctx)) + COST[sku] > ctx.env.MAPS_DAILY_BUDGET_USD) {
    throw new MapsUnavailable("budget", "今天的地圖用量到上限了");
  }
  // 先記帳再呼叫：失敗的請求也可能計費，寧可高估
  await ctx.db.insert(mapsUsage).values({ date: twDate(now), sku, costUsd: ctx.mapsProvider.simulated ? 0 : COST[sku] });
  let value: T;
  try {
    value = await fn();
  } catch (err) {
    ctx.log.warn({ sku, err: err instanceof Error ? err.message : String(err) }, "地圖服務呼叫失敗");
    throw new MapsUnavailable("api", "地圖服務現在連不上");
  }
  if (key && cache && value !== null) {
    const expiresAt = new Date(now.getTime() + cache.ttl);
    await ctx.db.insert(mapsCache).values({ key, value, expiresAt }).onConflictDoUpdate({ target: mapsCache.key, set: { value, expiresAt } });
  }
  return value;
}

const round = (p: LatLng) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;

export const maps = {
  autocomplete: (ctx: Ctx, input: string, session: string, near: LatLng | null): Promise<Suggestion[]> =>
    call(ctx, "autocomplete", { key: `${input}|${near ? round(near) : ""}`, ttl: HOUR }, () => ctx.mapsProvider.autocomplete(input, session, near)),
  details: (ctx: Ctx, placeId: string, session: string): Promise<GeoPlace> =>
    call(ctx, "details", null, () => ctx.mapsProvider.details(placeId, session)),
  geocode: (ctx: Ctx, address: string): Promise<GeoPlace | null> =>
    call(ctx, "geocode", { key: address, ttl: 24 * HOUR }, () => ctx.mapsProvider.geocode(address)),
  search: (ctx: Ctx, query: string, near: LatLng | null): Promise<GeoPlace[]> =>
    call(ctx, "search", { key: `${query}|${near ? round(near) : ""}`, ttl: 24 * HOUR }, () => ctx.mapsProvider.searchText(query, near)),
  route: (ctx: Ctx, r: RouteRequest): Promise<RouteResult | null> => {
    const slot = r.mode === "transit" ? `|${r.arriveBy?.toISOString()}|${Math.floor(ctx.clock.now().getTime() / (10 * 60_000))}` : "";
    return call(ctx, "route", { key: `${r.mode}|${round(r.from)}|${round(r.to)}${slot}`, ttl: r.mode === "transit" ? HOUR / 6 : 24 * HOUR }, () =>
      ctx.mapsProvider.route(r),
    );
  },
};
