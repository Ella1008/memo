import { randomInt } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { elders, reminders, sessions, users } from "../db/schema.ts";
import type { Ctx } from "./context.ts";
import { AppError } from "./errors.ts";
import { hashSecret, verifySecret } from "./security.ts";

export const NewAccount = z.object({
  elderName: z.string().trim().min(1).max(40),
  nickname: z.string().trim().min(1).max(20),
  birthYear: z.coerce.number().int().min(1900).max(2000),
  familyName: z.string().trim().min(1).max(40),
  email: z.email("Email 格式不對").transform((e) => e.toLowerCase()),
  guardian: z.boolean(),
});
export const NewPassword = z.string().min(10, "新密碼至少 10 個字").max(200);

// 去掉容易看錯的 0/O、1/I/L
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const random = (n: number, from = ALPHABET) => Array.from({ length: n }, () => from[randomInt(from.length)]).join("");

/** 建立一位長者和第一位家屬。密碼由系統產生，只顯示這一次。 */
export async function createAccount(ctx: Ctx, input: z.input<typeof NewAccount>) {
  const a = NewAccount.parse(input);
  const [taken] = await ctx.db.select({ id: users.id }).from(users).where(eq(users.email, a.email));
  if (taken) throw new AppError(409, "這個 Email 已經有帳號了", "email_taken");
  const secret = { deviceCode: random(8), pin: random(6, "0123456789"), password: random(14) };
  const elderId = await ctx.db.transaction(async (tx) => {
    const [e] = await tx.insert(elders).values({
      deviceCode: secret.deviceCode, pinHash: await hashSecret(secret.pin), name: a.elderName, nickname: a.nickname, birthYear: a.birthYear,
      birthplace: "", schools: [], occupation: "", languages: ["國語"], interests: [], sensitiveTopics: [],
    }).returning({ id: elders.id });
    await tx.insert(users).values({ elderId: e!.id, email: a.email, passwordHash: await hashSecret(secret.password), displayName: a.familyName, role: "family", isLegalGuardian: a.guardian });
    // 三餐先建好，用藥必須由家屬照藥單填
    await tx.insert(reminders).values([["早餐", "07:00"], ["午餐", "12:00"], ["晚餐", "17:00"]].map(([title, time]) => ({
      elderId: e!.id, kind: "meal" as const, title: title!, time: time!, weekdays: [0, 1, 2, 3, 4, 5, 6], detail: "", prepMinutes: 0, enabled: true,
    })));
    return e!.id;
  });
  return { elderId, ...secret };
}

/** 改密碼後，其他裝置上的家屬登入全部失效 */
export async function changePassword(ctx: Ctx, userId: string, current: string, next: string, keepTokenHash: string) {
  const [u] = await ctx.db.select().from(users).where(eq(users.id, userId));
  if (!u || !(await verifySecret(current, u.passwordHash))) throw new AppError(400, "目前的密碼不對", "bad_password");
  await ctx.db.update(users).set({ passwordHash: await hashSecret(next) }).where(eq(users.id, userId));
  await ctx.db.delete(sessions).where(and(eq(sessions.userId, userId), ne(sessions.tokenHash, keepTokenHash)));
}
