import { existsSync } from "node:fs";
import cookie from "@fastify/cookie";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import { eq } from "drizzle-orm";
import Fastify, { type FastifyServerOptions } from "fastify";
import { ZodError } from "zod";
import { openDb } from "./db/client.ts";
import { elders } from "./db/schema.ts";
import { DEMO, seedDemo } from "./db/seed.ts";
import type { Env } from "./env.ts";
import { authRoutes } from "./routes/auth.ts";
import { elderRoutes } from "./routes/elder.ts";
import { familyRoutes } from "./routes/family.ts";
import { miscRoutes } from "./routes/misc.ts";
import { createCtx } from "./services/context.ts";
import { AppError } from "./services/errors.ts";
import { Scheduler } from "./services/scheduler.ts";

const MB = 1024 * 1024;

export async function buildApp(env: Env, logger: FastifyServerOptions["logger"] = false) {
  const app = Fastify({ logger, bodyLimit: MB, trustProxy: env.TRUST_PROXY });
  const { db, kind, close } = await openDb(env);
  const ctx = createCtx(env, db, app.log);
  const scheduler = new Scheduler(ctx);

  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: 30 * MB, files: 1 } });
  await app.register(rateLimit, { global: false });

  app.addHook("onRequest", async (req, reply) => {
    void reply
      .header("x-content-type-options", "nosniff")
      .header("referrer-policy", "strict-origin-when-cross-origin")
      .header("x-frame-options", "DENY")
      .header("permissions-policy", "camera=(self), microphone=(self), geolocation=(self)");
    // Cookie 登入搭配同源檢查，擋掉其他網站代送的請求
    const origin = req.headers.origin;
    if (origin && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      const host = (env.TRUST_PROXY && req.headers["x-forwarded-host"]) || req.headers.host;
      if (URL.parse(origin)?.host !== host) throw new AppError(403, "不允許的來源", "bad_origin");
    }
  });
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) return reply.code(err.status).send({ error: err.message, code: err.code, ...err.extra });
    if (err instanceof ZodError) return reply.code(400).send({ error: err.issues[0]?.message ?? "資料格式不對", code: "invalid", fields: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status === 429) return reply.code(429).send({ error: "太快了，等一下再試。", code: "rate_limit" });
    if (status === 413) return reply.code(413).send({ error: "檔案太大，請小於 30 MB。", code: "too_large" });
    if (status < 500) return reply.code(status).send({ error: "這個請求沒有成功", code: "bad_request" });
    req.log.error({ err }, "未預期的錯誤");
    return reply.code(500).send({ error: "系統出了點問題，請再試一次。", code: "server" });
  });

  authRoutes(app, ctx);
  elderRoutes(app, ctx);
  familyRoutes(app, ctx);
  miscRoutes(app, ctx, scheduler);

  if (existsSync(env.WEB_DIST)) {
    await app.register(fastifyStatic, { root: env.WEB_DIST, setHeaders: (res, path) => void res.header("cache-control", path.includes("/assets/") ? "public, max-age=31536000, immutable" : "no-cache") });
  }
  app.setNotFoundHandler((req, reply) => {
    if (req.method === "GET" && !req.url.startsWith("/api/") && existsSync(env.WEB_DIST)) return reply.sendFile("index.html");
    return reply.code(404).send({ error: "找不到這個頁面", code: "not_found" });
  });

  if (env.SEED_DEMO) {
    const [demo] = await db.select({ id: elders.id }).from(elders).where(eq(elders.id, DEMO.elderId));
    if (!demo) await seedDemo(ctx);
  }
  app.addHook("onClose", async () => {
    await scheduler.stop();
    await close();
  });
  return { app, ctx, scheduler, dbKind: kind };
}
