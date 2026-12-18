import { addDays, twDate } from "@memo/shared";
import { and, asc, eq, gte } from "drizzle-orm";
import { chatMetrics } from "../db/schema.ts";
import { hasConsent } from "./consent.ts";
import type { Ctx } from "./context.ts";

export const TREND_WEEKS = 12;

/** 那一週的星期一 */
export function weekOf(date: string): string {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((day + 6) % 7));
}

export interface WeekPoint {
  week: string;
  chats: number;
  utterances: number;
  /** 平均每句幾個字 */
  avgLength: number;
  richness: number;
  repeatRatio: number;
  charsPerMinute: number | null;
}

/** 最近 12 週，每週一個點。比例用字數或句數加權，話說得多的聊天影響比較大 */
export async function cognitionTrend(ctx: Ctx, elderId: string) {
  const thisWeek = weekOf(twDate(ctx.clock.now()));
  const since = addDays(thisWeek, -7 * (TREND_WEEKS - 1));
  const rows = await ctx.db.select().from(chatMetrics).where(and(eq(chatMetrics.elderId, elderId), gte(chatMetrics.date, since))).orderBy(asc(chatMetrics.date));
  const weeks: WeekPoint[] = [];
  for (let i = 0; i < TREND_WEEKS; i++) {
    const week = addDays(since, 7 * i);
    const r = rows.filter((x) => weekOf(x.date) === week);
    const chars = r.reduce((n, x) => n + x.chars, 0);
    const utterances = r.reduce((n, x) => n + x.utterances, 0);
    if (!r.length || !chars) continue;
    const timed = r.filter((x) => x.charsPerMinute !== null);
    const timedChars = timed.reduce((n, x) => n + x.chars, 0);
    weeks.push({
      week, chats: r.length, utterances,
      avgLength: chars / Math.max(1, utterances),
      richness: r.reduce((n, x) => n + x.richness * x.chars, 0) / chars,
      repeatRatio: r.reduce((n, x) => n + x.repeatRatio * x.utterances, 0) / Math.max(1, utterances),
      charsPerMinute: timedChars ? timed.reduce((n, x) => n + x.charsPerMinute! * x.chars, 0) / timedChars : null,
    });
  }
  return { since, weeks, consent: await hasConsent(ctx, elderId, "chat_summary") };
}
