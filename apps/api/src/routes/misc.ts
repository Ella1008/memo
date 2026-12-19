import { DateStr, TimeStr, twDateTime } from "@memo/shared";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { MockMaps } from "../adapters/maps-mock.ts";
import { MockRobot } from "../adapters/robot.ts";
import type { Audience } from "../bus.ts";
import { files, photoRecords } from "../db/schema.ts";
import { fillSampleDay } from "../db/sample-day.ts";
import { DEMO } from "../db/seed.ts";
import { sessionOf } from "../services/auth.ts";
import { hasConsent } from "../services/consent.ts";
import type { Ctx } from "../services/context.ts";
import { AppError, notFound } from "../services/errors.ts";
import type { Scheduler } from "../services/scheduler.ts";

export function miscRoutes(app: FastifyInstance, ctx: Ctx, scheduler: Scheduler) {
  app.get("/api/health", async () => ({ ok: true }));

  /* ---------- 即時推送 ---------- */
  app.get<{ Params: { audience: string } }>("/api/stream/:audience", async (req, reply) => {
    const audience: Audience = req.params.audience === "family" ? "family" : "elder";
    const s = await sessionOf(ctx, req, audience);
    if (!s) throw new AppError(401, "請先登入", "login");
    reply.hijack();
    const { raw } = reply;
    raw.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no" });
    const send = (e: unknown) => raw.write(`data: ${JSON.stringify(e)}\n\n`);
    raw.write("retry: 2000\n\n");
    send({ type: "clock", now: ctx.clock.now().toISOString() });
    const off = ctx.bus.subscribe(s.elderId, audience, send);
    // 每 10 秒送一次時間：前端沒收到就知道斷線了；登入失效（登出、改密碼）時也在這裡關閉
    const beat = setInterval(() => {
      void sessionOf(ctx, req, audience).then((alive) => (alive ? send({ type: "clock", now: ctx.clock.now().toISOString() }) : raw.end()), () => raw.end());
    }, 10_000);
    const limit = ctx.env.STREAM_MAX_SECONDS ? setTimeout(() => raw.end(), ctx.env.STREAM_MAX_SECONDS * 1000) : undefined;
    raw.on("close", () => {
      clearInterval(beat);
      clearTimeout(limit);
      off();
    });
  });

  /* ---------- 檔案（解密後輸出） ---------- */
  app.get<{ Params: { id: string } }>("/api/files/:id", async (req, reply) => {
    const [f] = await ctx.db.select().from(files).where(eq(files.id, req.params.id));
    const [elder, family] = await Promise.all([sessionOf(ctx, req, "elder"), sessionOf(ctx, req, "family")]);
    if (!f || (elder?.elderId !== f.elderId && family?.elderId !== f.elderId)) throw notFound("這個檔案");
    if (elder?.elderId !== f.elderId) {
      const [photo] = await ctx.db.select({ id: photoRecords.id }).from(photoRecords).where(eq(photoRecords.fileId, f.id));
      if (photo && !(await hasConsent(ctx, f.elderId, "photo_share"))) throw new AppError(403, "長者沒有同意分享照片", "no_consent");
    }
    const bytes = await ctx.storage.get(f.key);
    void reply
      .type(f.mime)
      .header("cache-control", "private, no-store")
      .header("x-content-type-options", "nosniff")
      .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
      .header("accept-ranges", "bytes");
    // Safari 播放影音需要 Range
    const m = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    if (!m) return reply.send(bytes);
    const start = Number(m[1]);
    const end = Math.min(m[2] ? Number(m[2]) : bytes.length - 1, bytes.length - 1);
    if (start > end) return reply.code(416).header("content-range", `bytes */${bytes.length}`).send();
    return reply.code(206).header("content-range", `bytes ${start}-${end}/${bytes.length}`).send(bytes.subarray(start, end + 1));
  });

  /* ---------- 示範工具：正式環境不註冊 ---------- */
  if (!ctx.env.DEMO_TOOLS) return;
  const needLogin = async (req: Parameters<typeof sessionOf>[1]) => {
    if (!(await sessionOf(ctx, req, "elder")) && !(await sessionOf(ctx, req, "family"))) throw new AppError(401, "請先登入", "login");
  };
  app.post("/api/dev/clock", async (req) => {
    await needLogin(req);
    const b = z.union([z.object({ date: DateStr, time: TimeStr, second: z.number().int().min(0).max(59).default(0) }), z.object({ reset: z.literal(true) })]).parse(req.body);
    await scheduler.jumpTo("reset" in b ? new Date() : new Date(twDateTime(b.date, b.time).getTime() + b.second * 1000));
    if ("reset" in b) ctx.clock.reset();
    await scheduler.tick();
    return { now: ctx.clock.now().toISOString() };
  });
  app.post("/api/dev/sample-day", async (req) => {
    await needLogin(req);
    await fillSampleDay(ctx);
    return { ok: true };
  });
  app.post("/api/dev/battery", async (req) => {
    await needLogin(req);
    const { level } = z.object({ level: z.number().int().min(1).max(100) }).parse(req.body);
    const robot = ctx.robots.get(DEMO.elderId);
    if (robot instanceof MockRobot) robot.setBattery(level);
    await scheduler.tick();
    return { ok: true };
  });
  app.post("/api/dev/maps", async (req) => {
    await needLogin(req);
    const { down } = z.object({ down: z.boolean() }).parse(req.body);
    if (ctx.mapsProvider instanceof MockMaps) ctx.mapsProvider.down = down;
    return { ok: true };
  });
}
