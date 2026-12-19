import { MINUTE, spokenTime, twDate, twDateTime, twTime, type OccurrenceView } from "@memo/shared";
import { and, asc, desc, eq, gte, lte } from "drizzle-orm";
import { mealLogs, medicationLogs, occurrences } from "../db/schema.ts";
import type { Ctx } from "./context.ts";
import { notFound } from "./errors.ts";
import { notifyFamily } from "./notifications.ts";

export const RESPONSE_TIMEOUT_MS = 90_000;
const SNOOZE_MS = 10 * MINUTE;
const MAX_SNOOZES = 3;
/** 喝水一天提醒好幾次，漏一次不吵家人；連續這麼多次沒回應才通知 */
export const WATER_MISSES = 3;

/** 沒回應或不想做都沒關係的提醒：不通知家人，也不列入「要留意」 */
export const GENTLE: ReadonlySet<OccurrenceView["kind"]> = new Set(["water", "photo_ask"]);

type Row = typeof occurrences.$inferSelect;
export interface NewOccurrence {
  dedupeKey: string;
  kind: OccurrenceView["kind"];
  refId: string | null;
  title: string;
  speech: string;
  lines: { label: string; value: string }[];
  needsResponse: boolean;
  scheduledFor: Date;
}

const PRIORITY: Record<OccurrenceView["kind"], number> = {
  departure: 0, medication: 1, visit: 2, meal: 3, medication_prep: 4, other: 4, water: 5, event_soon: 5, daily_brief: 6, photo_ask: 7,
};

export const toView = (r: Row): OccurrenceView => ({
  id: r.id, kind: r.kind, title: r.title, speech: r.speech, lines: r.lines, needsResponse: r.needsResponse,
  status: r.status, scheduledFor: r.scheduledFor.toISOString(), firedAt: r.firedAt?.toISOString() ?? null, refId: r.refId,
});

/** 排入佇列。同一個 dedupeKey 只會成功一次。 */
export async function enqueue(ctx: Ctx, elderId: string, o: NewOccurrence): Promise<boolean> {
  const rows = await ctx.db
    .insert(occurrences)
    .values({ ...o, elderId, priority: PRIORITY[o.kind], status: "queued" })
    .onConflictDoNothing({ target: [occurrences.elderId, occurrences.dedupeKey] })
    .returning({ id: occurrences.id });
  return rows.length > 0;
}

export async function currentOccurrence(ctx: Ctx, elderId: string): Promise<OccurrenceView | null> {
  const [r] = await ctx.db.select().from(occurrences).where(and(eq(occurrences.elderId, elderId), eq(occurrences.status, "pending"))).limit(1);
  return r ? toView(r) : null;
}

/** 一次只跳一個提醒。前一個還沒結束就讓其他的排隊。 */
export async function dispatch(ctx: Ctx, elderId: string): Promise<void> {
  if (await currentOccurrence(ctx, elderId)) return;
  const now = ctx.clock.now();
  const [next] = await ctx.db
    .select()
    .from(occurrences)
    .where(and(eq(occurrences.elderId, elderId), eq(occurrences.status, "queued"), lte(occurrences.scheduledFor, now)))
    .orderBy(asc(occurrences.priority), asc(occurrences.scheduledFor))
    .limit(1);
  if (!next) return;
  const [fired] = await ctx.db
    .update(occurrences)
    .set({ status: "pending", firedAt: now })
    .where(and(eq(occurrences.id, next.id), eq(occurrences.status, "queued")))
    .returning();
  if (!fired) return;
  ctx.bus.publish(elderId, "elder", { type: "occurrence", occurrence: toView(fired) });
  ctx.bus.changed(elderId, "reminders");
}

async function writeLog(ctx: Ctx, r: Row, status: "done" | "later" | "unsure" | "no_response") {
  const table = r.kind === "medication" ? medicationLogs : r.kind === "meal" ? mealLogs : null;
  if (table) await ctx.db.insert(table).values({ elderId: r.elderId, occurrenceId: r.id, title: r.title, status, createdAt: ctx.clock.now() });
}

async function close(ctx: Ctx, r: Row, status: Row["status"], transcript: string, via: string): Promise<boolean> {
  const updated = await ctx.db
    .update(occurrences)
    .set({ status, respondedAt: ctx.clock.now(), transcript, via })
    .where(and(eq(occurrences.id, r.id), eq(occurrences.status, "pending")))
    .returning({ id: occurrences.id });
  if (!updated.length) return false;
  ctx.bus.publish(r.elderId, "elder", { type: "occurrence.closed", id: r.id, status });
  ctx.bus.changed(r.elderId, "reminders");
  return true;
}

export type Response = "done" | "later" | "unsure" | "ack" | "companion" | "shown";

/** 長者回應後，回傳米莫接下來要說的話 */
export async function respond(ctx: Ctx, elderId: string, id: string, intent: Response, transcript: string, via: string): Promise<{ say: string }> {
  const [r] = await ctx.db.select().from(occurrences).where(and(eq(occurrences.id, id), eq(occurrences.elderId, elderId)));
  if (!r) throw notFound("這個提醒");
  if (r.status !== "pending") return { say: "" };

  const quote = transcript ? `（長者說：「${transcript}」）` : "";
  const warn = (title: string, body: string) =>
    notifyFamily(ctx, elderId, { severity: "warning", title, body: body + quote, refType: "occurrence", refId: r.id });

  if (intent === "shown" && r.needsResponse) return { say: "" }; // 要回應的提醒不能用「看過了」結案
  if (intent === "later") {
    const count = Number(r.dedupeKey.match(/#(\d+)$/)?.[1] ?? 0);
    if (!(await close(ctx, r, "later", transcript, via))) return { say: "" };
    await writeLog(ctx, r, "later");
    if (r.kind === "water" && count >= 1) return { say: "好，想喝的時候再喝。" };
    if (r.kind === "photo_ask" && count >= 1) return { say: "好，這次先不拍。想拍的時候再跟我說。" };
    if (count >= MAX_SNOOZES) {
      await warn(`${r.title}延後了很多次`, `已經延後 ${count + 1} 次，請幫忙確認。`);
      return { say: "好，我也跟家人說一聲，請他們幫忙看看。" };
    }
    const at = new Date(ctx.clock.now().getTime() + SNOOZE_MS);
    await enqueue(ctx, elderId, {
      dedupeKey: `${r.dedupeKey.replace(/#\d+$/, "")}#${count + 1}`, kind: r.kind, refId: r.refId, title: r.title,
      speech: r.speech, lines: r.lines, needsResponse: r.needsResponse, scheduledFor: at,
    });
    return { say: `好，慢慢來。我${spokenTime(twTime(at))}再叫您。` };
  }
  if (intent === "unsure") {
    if (!(await close(ctx, r, "unsure", transcript, via))) return { say: "" };
    await writeLog(ctx, r, "unsure");
    if (r.kind === "water") return { say: "好，現在不喝沒關係。口渴的時候記得喝一點。" };
    if (r.kind === "photo_ask") return { say: "好，那我們不拍。" };
    if (r.kind === "medication") {
      await warn(`不確定有沒有吃藥：${r.title}`, "長者不確定是否已經用藥，請幫忙確認，避免重複吃藥。");
      return { say: "沒關係。先不要再吃，我請家人幫您確認。" };
    }
    if (r.kind === "departure") {
      await warn(`可能不想出門：${r.title}`, "長者對出門有疑慮，請打電話關心一下。");
      return { say: "沒關係，先不急著出門。我請家人打電話給您。" };
    }
    await warn(`需要確認：${r.title}`, "長者不確定，請幫忙確認。");
    return { say: "沒關係，我請家人幫您確認。" };
  }
  if (intent === "companion") {
    if (!(await close(ctx, r, "companion", transcript, via))) return { say: "" };
    await notifyFamily(ctx, elderId, {
      severity: "urgent", title: `請陪長者出門：${r.title}`, body: `長者希望有家人陪同。${r.lines.map((l) => `${l.label} ${l.value}`).join("，")}${quote}`,
      refType: "occurrence", refId: r.id,
    });
    return { say: "好，我馬上跟家人說。請先在家裡等一下。" };
  }
  if (!(await close(ctx, r, "done", transcript, via))) return { say: "" };
  await writeLog(ctx, r, "done");
  if (r.kind === "photo_ask") return { say: "" }; // 畫面直接打開鏡頭，由拍照頁接著說
  if (r.kind === "departure") return { say: "好，那我們準備出門。東西帶好，慢慢走。" };
  if (r.kind === "medication") return { say: "好，我記下來了。您好棒。" };
  if (r.kind === "meal") return { say: "好，吃飽最重要。" };
  if (r.kind === "water") return { say: "好，有喝水真好。" };
  return { say: r.needsResponse ? "好，我知道了。" : "" };
}

/** 今天最近連續幾次喝水提醒沒有回應 */
async function waterMisses(ctx: Ctx, elderId: string): Promise<number> {
  const rows = await ctx.db
    .select({ status: occurrences.status })
    .from(occurrences)
    .where(and(eq(occurrences.elderId, elderId), eq(occurrences.kind, "water"), gte(occurrences.firedAt, twDateTime(twDate(ctx.clock.now()), "00:00"))))
    .orderBy(desc(occurrences.firedAt));
  const i = rows.findIndex((r) => r.status !== "no_response");
  return i < 0 ? rows.length : i;
}

/** 90 秒沒有回應：記成「未回應」並通知照護者 */
export async function expire(ctx: Ctx, elderId: string): Promise<void> {
  const limit = new Date(ctx.clock.now().getTime() - RESPONSE_TIMEOUT_MS);
  const rows = await ctx.db
    .select()
    .from(occurrences)
    .where(and(eq(occurrences.elderId, elderId), eq(occurrences.status, "pending"), lte(occurrences.firedAt, limit)));
  for (const r of rows) {
    if (!r.needsResponse) {
      await close(ctx, r, "done", "", "system");
      continue;
    }
    if (!(await close(ctx, r, "no_response", "", "system"))) continue;
    await writeLog(ctx, r, "no_response");
    if (r.kind === "water") {
      const n = await waterMisses(ctx, elderId);
      if (n % WATER_MISSES === 0) await notifyFamily(ctx, elderId, { severity: "warning", title: `喝水提醒連續 ${n} 次沒有回應`, body: "請打電話關心一下，也提醒長者喝水。", refType: "occurrence", refId: r.id });
      continue;
    }
    if (GENTLE.has(r.kind)) continue;
    await notifyFamily(ctx, elderId, {
      severity: "warning", title: `未回應：${r.title}`,
      body: `${twTime(r.firedAt!)} 提醒後 90 秒沒有回應，請打電話或到場關心。`, refType: "occurrence", refId: r.id,
    });
  }
}
