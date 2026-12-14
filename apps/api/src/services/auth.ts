import { and, eq, gt } from "drizzle-orm";
import type { FastifyReply, FastifyRequest } from "fastify";
import { elders, sessions, users } from "../db/schema.ts";
import type { Ctx } from "./context.ts";
import { AppError } from "./errors.ts";
import { notifyFamily } from "./notifications.ts";
import { newToken, sha256, verifySecret } from "./security.ts";

const TTL = { elder: 180 * 86400_000, family: 14 * 86400_000 };
const COOKIE = { elder: "memo_elder", family: "memo_family" } as const;
const MAX_PIN_FAILS = 5;
const LOCK_MS = 5 * 60_000;

// 帳號不存在時也跑一次雜湊，回應時間不會洩漏帳號是否存在
const DUMMY = "00000000000000000000000000000000:" + "0".repeat(64);

async function open(ctx: Ctx, reply: FastifyReply, kind: "elder" | "family", elderId: string, userId: string | null) {
  const token = newToken();
  // 登入期限用真實時間，不受示範時鐘影響
  const expiresAt = new Date(Date.now() + TTL[kind]);
  await ctx.db.insert(sessions).values({ tokenHash: sha256(token), kind, elderId, userId, expiresAt });
  reply.setCookie(COOKIE[kind], token, { httpOnly: true, sameSite: "lax", secure: ctx.env.COOKIE_SECURE, path: "/", expires: expiresAt });
}

export async function closeSession(ctx: Ctx, req: FastifyRequest, reply: FastifyReply, kind: "elder" | "family") {
  const token = req.cookies[COOKIE[kind]];
  if (token) await ctx.db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
  reply.clearCookie(COOKIE[kind], { path: "/" });
}

export async function sessionOf(ctx: Ctx, req: FastifyRequest, kind: "elder" | "family") {
  const token = req.cookies[COOKIE[kind]];
  if (!token) return null;
  const [s] = await ctx.db.select().from(sessions).where(and(eq(sessions.tokenHash, sha256(token)), eq(sessions.kind, kind), gt(sessions.expiresAt, new Date())));
  return s ?? null;
}

export async function loginFamily(ctx: Ctx, reply: FastifyReply, email: string, password: string) {
  const [u] = await ctx.db.select().from(users).where(eq(users.email, email.trim().toLowerCase()));
  const ok = await verifySecret(password, u?.passwordHash ?? DUMMY);
  if (!u || !ok) throw new AppError(401, "Email 或密碼不對", "bad_login");
  await open(ctx, reply, "family", u.elderId, u.id);
}

export async function loginPin(ctx: Ctx, reply: FastifyReply, deviceCode: string, pin: string) {
  const [e] = await ctx.db.select().from(elders).where(eq(elders.deviceCode, deviceCode));
  if (!e) throw new AppError(404, "這台米莫還沒有設定好，請家人幫忙。", "no_device");
  const now = new Date();
  if (e.pinLockedUntil && e.pinLockedUntil > now) throw new AppError(423, "先休息一下，等幾分鐘再試。也可以請家人幫忙。", "locked", { lockedUntil: e.pinLockedUntil.toISOString() });
  if (await verifySecret(pin, e.pinHash)) {
    await ctx.db.update(elders).set({ pinFails: 0, pinLockedUntil: null }).where(eq(elders.id, e.id));
    return open(ctx, reply, "elder", e.id, null);
  }
  const fails = e.pinFails + 1;
  const locked = fails >= MAX_PIN_FAILS;
  await ctx.db.update(elders).set({ pinFails: locked ? 0 : fails, pinLockedUntil: locked ? new Date(now.getTime() + LOCK_MS) : null }).where(eq(elders.id, e.id));
  if (locked) {
    await notifyFamily(ctx, e.id, { severity: "warning", title: "米莫登入密碼輸入錯誤太多次", body: "已暫停 5 分鐘。您可以在後台的「長者資料」重設密碼。", refType: "auth", refId: null });
    throw new AppError(423, "先休息一下，等幾分鐘再試。我已經請家人幫忙了。", "locked");
  }
  throw new AppError(401, "密碼不對，沒關係，再試一次。", "bad_pin", { left: MAX_PIN_FAILS - fails });
}

/** 只是示範流程，沒有任何臉部比對。正式環境 DEMO_TOOLS=false 時完全停用。 */
export async function loginFaceDemo(ctx: Ctx, reply: FastifyReply, deviceCode: string) {
  if (!ctx.env.DEMO_TOOLS) throw new AppError(403, "臉部登入還沒有開放，請用密碼。", "disabled");
  const [e] = await ctx.db.select().from(elders).where(eq(elders.deviceCode, deviceCode));
  if (!e) throw new AppError(404, "這台米莫還沒有設定好，請家人幫忙。", "no_device");
  return open(ctx, reply, "elder", e.id, null);
}
