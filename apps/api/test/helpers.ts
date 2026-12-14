import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { twDateTime } from "@memo/shared";
import { buildApp } from "../src/app.ts";
import { DEMO, seedDemo } from "../src/db/seed.ts";
import { loadEnv } from "../src/env.ts";

export async function harness(date = "2026-03-02", time = "06:30") {
  const env = loadEnv({
    DATABASE_URL: process.env.TEST_DATABASE_URL ?? "memory", DATA_DIR: mkdtempSync(join(tmpdir(), "memo-test-")), WEB_DIST: "/nonexistent",
    SEED_DEMO: "false", DEMO_TOOLS: "true", AI_PROVIDER: "mock", MAPS_PROVIDER: "mock", SMS_PROVIDER: "mock", LINE_PROVIDER: "mock", EMAIL_PROVIDER: "mock", STORAGE_PROVIDER: "local",
  });
  const { app, ctx, scheduler } = await buildApp(env);
  ctx.clock.jumpTo(twDateTime(date, time));
  await seedDemo(ctx);

  const login = async (url: string, payload: object) => {
    const r = await app.inject({ method: "POST", url, payload });
    return Object.fromEntries(r.cookies.map((c) => [c.name, c.value]));
  };
  const cookies = {
    elder: await login("/api/auth/pin", { deviceCode: DEMO.deviceCode, pin: DEMO.pin }),
    family: await login("/api/auth/family", { email: DEMO.email, password: DEMO.password }),
  };
  const call = async (who: "elder" | "family", method: "GET" | "POST" | "PUT" | "DELETE", path: string, payload?: object) => {
    const r = await app.inject({ method, url: `/api/${who}${path}`, cookies: cookies[who], ...(payload ? { payload } : {}) });
    return { status: r.statusCode, body: r.json() };
  };
  return {
    app, ctx, scheduler, call, cookies,
    /** 跳到某一刻並跑一次排程 */
    at: async (d: string, t: string, second = 0) => {
      await scheduler.jumpTo(new Date(twDateTime(d, t).getTime() + second * 1000));
      await scheduler.tick();
    },
    /** 時間往前走（不清除正在等待的提醒） */
    pass: async (seconds: number) => {
      ctx.clock.jumpTo(new Date(ctx.clock.now().getTime() + seconds * 1000));
      await scheduler.tick();
    },
    current: async () => (await call("elder", "GET", "/occurrence")).body.occurrence,
    close: () => app.close(),
  };
}
export type Harness = Awaited<ReturnType<typeof harness>>;
