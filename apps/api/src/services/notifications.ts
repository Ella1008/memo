import { and, eq } from "drizzle-orm";
import type { Channel } from "../adapters/notify.ts";
import { familyMembers, notifications } from "../db/schema.ts";
import type { Ctx } from "./context.ts";

export interface Message {
  severity: "info" | "warning" | "urgent";
  title: string;
  body: string;
  refType: string;
  refId: string | null;
}

/**
 * 通知家屬。urgent 通知所有家人，其餘只通知標記為「照護者」的人。
 * 先寫入 sending 再送，畫面可以即時看到每一則的送達狀態。
 */
export async function notifyFamily(ctx: Ctx, elderId: string, m: Message, only?: Channel[]): Promise<void> {
  const members = await ctx.db
    .select()
    .from(familyMembers)
    .where(m.severity === "urgent" ? eq(familyMembers.elderId, elderId) : and(eq(familyMembers.elderId, elderId), eq(familyMembers.isCaregiver, true)));

  const targets = [
    ...(only ? [] : [{ member: null, channel: "inapp" as const }]),
    // 一般資訊只放後台，不用簡訊或 LINE 打擾家人
    ...(m.severity === "info" && !only
      ? []
      : members.flatMap((member) => (only ?? member.channels).filter((c) => c !== "inapp").map((channel) => ({ member, channel })))),
  ];
  if (targets.length === 0) return;

  const rows = await ctx.db
    .insert(notifications)
    .values(
      targets.map(({ member, channel }) => ({
        elderId, memberId: member?.id ?? null, recipient: member ? `${member.relation} ${member.name}` : "家屬後台", channel,
        severity: m.severity, title: m.title, body: m.body, refType: m.refType, refId: m.refId,
        status: "sending" as const, simulated: ctx.notify[channel].simulated, createdAt: ctx.clock.now(),
      })),
    )
    .returning();
  ctx.bus.changed(elderId, "notifications");
  if (m.severity !== "info") ctx.bus.publish(elderId, "family", { type: "alert", title: m.title, body: m.body });

  void Promise.all(
    rows.map(async (row, i) => {
      const { member, channel } = targets[i]!;
      let status: "sent" | "failed" = "sent";
      let error: string | null = null;
      try {
        await ctx.notify[channel].send(member ?? { name: "", phone: "", email: "", lineUserId: "" }, { title: m.title, body: m.body });
      } catch (err) {
        status = "failed";
        error = err instanceof Error ? err.message : "送出失敗";
      }
      await ctx.db.update(notifications).set({ status, error }).where(eq(notifications.id, row.id));
    }),
  )
    .then(() => ctx.bus.changed(elderId, "notifications"))
    .catch((err) => ctx.log.error({ err }, "更新通知狀態失敗"));
}
