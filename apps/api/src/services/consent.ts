import { and, desc, eq } from "drizzle-orm";
import { auditLogs, consentRecords } from "../db/schema.ts";
import type { Ctx } from "./context.ts";

export type Scope = "chat_summary" | "live_location" | "photo_share";

export async function latestConsent(ctx: Ctx, elderId: string, scope: Scope) {
  const [r] = await ctx.db
    .select()
    .from(consentRecords)
    .where(and(eq(consentRecords.elderId, elderId), eq(consentRecords.scope, scope)))
    .orderBy(desc(consentRecords.createdAt))
    .limit(1);
  return r ?? null;
}
/** 沒有紀錄就是不同意 */
export const hasConsent = async (ctx: Ctx, elderId: string, scope: Scope) => (await latestConsent(ctx, elderId, scope))?.granted ?? false;

export async function setConsent(ctx: Ctx, elderId: string, scope: Scope, granted: boolean, by: "elder" | "guardian", userId: string | null) {
  await ctx.db.insert(consentRecords).values({ elderId, scope, granted, grantedBy: by, userId, createdAt: ctx.clock.now() });
  await audit(ctx, elderId, by === "elder" ? "長者本人" : `法定代理人 ${userId}`, granted ? "同意" : "撤回同意", scope);
  ctx.bus.changed(elderId, "consents", "live");
}

export async function audit(ctx: Ctx, elderId: string, actor: string, action: string, target: string) {
  await ctx.db.insert(auditLogs).values({ elderId, actor, action, target, createdAt: ctx.clock.now() });
}
