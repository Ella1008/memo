import { measureChat, MINUTE, needsHelp, speechChars, twDate } from "@memo/shared";
import { and, eq, isNull, lt, sql } from "drizzle-orm";
import type { ElderContext } from "../adapters/ai.ts";
import { chatMetrics, chats, chatSummaries, interactionLogs } from "../db/schema.ts";
import { hasConsent, latestConsent } from "./consent.ts";
import { withAi, type Ctx } from "./context.ts";
import { AppError, notFound } from "./errors.ts";
import { notifyFamily } from "./notifications.ts";
import type { Elder } from "./travel.ts";

const MAX_HISTORY = 24;
const IDLE_MS = 30 * MINUTE;

export const elderContext = (e: Elder): ElderContext => ({
  nickname: e.nickname, birthYear: e.birthYear, birthplace: e.birthplace, schools: e.schools,
  occupation: e.occupation, interests: e.interests, sensitiveTopics: e.sensitiveTopics,
});

export async function startChat(ctx: Ctx, elder: Elder, language: "國語" | "台語" | "客語") {
  const now = ctx.clock.now();
  const greeting = `${elder.nickname}，我是米莫。今天想聊什麼呢？`;
  const [chat] = await ctx.db
    .insert(chats)
    .values({ elderId: elder.id, language, turns: [], startedAt: now, lastActiveAt: now })
    .returning({ id: chats.id });
  await ctx.db.insert(interactionLogs).values({ elderId: elder.id, type: "chat", detail: language, createdAt: now });
  // 長者同意把聊天重點給家人看，畫面才會開始聽咳嗽聲
  return { id: chat!.id, say: greeting, provider: ctx.ai.name, hearCough: await hasConsent(ctx, elder.id, "chat_summary") };
}

async function openChat(ctx: Ctx, elderId: string, id: string) {
  const [c] = await ctx.db.select().from(chats).where(and(eq(chats.id, id), eq(chats.elderId, elderId)));
  if (!c) throw notFound("這段聊天");
  if (c.endedAt) throw new AppError(409, "這段聊天已經結束了", "ended");
  return c;
}

export async function sendChat(ctx: Ctx, elder: Elder, id: string, text: string, speechMs?: number) {
  const c = await openChat(ctx, elder.id, id);
  // 有量到說話時間的句子才算進語速
  const timed = speechMs && speechMs > 0 ? { speechChars: c.speechChars + speechChars(text).length, speechMs: c.speechMs + speechMs } : {};
  const { value: say, provider, degraded } = await withAi(ctx, (ai) => ai.chat(elderContext(elder), c.language, c.turns.slice(-MAX_HISTORY), text));
  await ctx.db
    .update(chats)
    .set({ turns: [...c.turns, { role: "user", text }, { role: "assistant", text: say }], turnCount: c.turnCount + 1, lastActiveAt: ctx.clock.now(), ...timed })
    .where(eq(chats.id, id));
  return { say, provider, degraded, offerHelp: needsHelp(text) };
}

/** 聊天時聽到咳嗽。沒有同意就不記，也不通知 */
export async function recordCough(ctx: Ctx, elder: Elder, id: string, b: { coughs: number; choke?: "yes" | "no_answer" }) {
  const c = await openChat(ctx, elder.id, id);
  if (!(await hasConsent(ctx, elder.id, "chat_summary"))) return { recorded: false };
  await ctx.db.update(chats).set({
    coughs: sql`${chats.coughs} + ${b.coughs}`,
    chokes: sql`${chats.chokes} + ${b.choke === "yes" ? 1 : 0}`,
    coughNoAnswer: sql`${chats.coughNoAnswer} + ${b.choke === "no_answer" ? 1 : 0}`,
  }).where(eq(chats.id, id));
  if (b.choke) {
    await notifyFamily(ctx, elder.id, {
      severity: "warning", refType: "chat", refId: c.id,
      title: b.choke === "yes" ? `${elder.nickname}說剛剛嗆到了` : `${elder.nickname}連續咳嗽，問了沒有回應`,
      body: b.choke === "yes" ? "跟米莫聊天時連續咳嗽，長者自己說是嗆到。請打電話關心一下。" : "跟米莫聊天時連續咳嗽，米莫問是不是嗆到，沒有聽到回答。請馬上打電話或到場看看。",
    });
  }
  ctx.bus.changed(elder.id, "chats");
  return { recorded: true };
}

/**
 * 結束聊天。有授權才產生摘要與量化指標；不論有沒有授權，原文都會清掉。
 * 量化指標只存數字（句數、字數、詞彙豐富度、重複比例、語速），看不出說了什麼。
 */
export async function endChat(ctx: Ctx, elder: Elder, id: string): Promise<{ summarized: boolean }> {
  const c = await openChat(ctx, elder.id, id);
  let summarized = false;
  try {
    const consent = await latestConsent(ctx, elder.id, "chat_summary");
    const said = c.turns.filter((t) => t.role === "user").map((t) => t.text);
    if (consent?.granted && said.length) {
      const m = measureChat(said, { chars: c.speechChars, ms: c.speechMs });
      if (m.chars) await ctx.db.insert(chatMetrics).values({ elderId: elder.id, date: twDate(c.startedAt), ...m, createdAt: ctx.clock.now() });
    }
    if (consent?.granted && c.turns.length) {
      const { value: summary, provider } = await withAi(ctx, (ai) => ai.summarize(elderContext(elder), c.turns));
      // 產生摘要需要幾秒，期間長者可能撤回同意
      if (await hasConsent(ctx, elder.id, "chat_summary")) {
        await ctx.db.insert(chatSummaries).values({ elderId: elder.id, chatId: c.id, consentId: consent.id, summary, provider, createdAt: ctx.clock.now() });
        summarized = true;
      }
    }
  } finally {
    await ctx.db.update(chats).set({ turns: [], endedAt: ctx.clock.now() }).where(eq(chats.id, id));
  }
  ctx.bus.changed(elder.id, "chats");
  return { summarized };
}

export async function closeIdleChats(ctx: Ctx, elder: Elder): Promise<void> {
  const limit = new Date(ctx.clock.now().getTime() - IDLE_MS);
  const rows = await ctx.db.select({ id: chats.id }).from(chats).where(and(eq(chats.elderId, elder.id), isNull(chats.endedAt), lt(chats.lastActiveAt, limit)));
  for (const r of rows) await endChat(ctx, elder, r.id);
}
