import { MINUTE, needsHelp } from "@memo/shared";
import { and, eq, isNull, lt } from "drizzle-orm";
import type { ElderContext } from "../adapters/ai.ts";
import { chats, chatSummaries, interactionLogs } from "../db/schema.ts";
import { hasConsent, latestConsent } from "./consent.ts";
import { withAi, type Ctx } from "./context.ts";
import { AppError, notFound } from "./errors.ts";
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
  return { id: chat!.id, say: greeting, provider: ctx.ai.name };
}

async function openChat(ctx: Ctx, elderId: string, id: string) {
  const [c] = await ctx.db.select().from(chats).where(and(eq(chats.id, id), eq(chats.elderId, elderId)));
  if (!c) throw notFound("這段聊天");
  if (c.endedAt) throw new AppError(409, "這段聊天已經結束了", "ended");
  return c;
}

export async function sendChat(ctx: Ctx, elder: Elder, id: string, text: string) {
  const c = await openChat(ctx, elder.id, id);
  const { value: say, provider, degraded } = await withAi(ctx, (ai) => ai.chat(elderContext(elder), c.language, c.turns.slice(-MAX_HISTORY), text));
  await ctx.db
    .update(chats)
    .set({ turns: [...c.turns, { role: "user", text }, { role: "assistant", text: say }], turnCount: c.turnCount + 1, lastActiveAt: ctx.clock.now() })
    .where(eq(chats.id, id));
  return { say, provider, degraded, offerHelp: needsHelp(text) };
}

/** 結束聊天。有授權才產生摘要；不論有沒有授權，原文都會清掉。 */
export async function endChat(ctx: Ctx, elder: Elder, id: string): Promise<{ summarized: boolean }> {
  const c = await openChat(ctx, elder.id, id);
  let summarized = false;
  try {
    const consent = await latestConsent(ctx, elder.id, "chat_summary");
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
