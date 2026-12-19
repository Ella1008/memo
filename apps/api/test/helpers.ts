import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { twDateTime } from "@memo/shared";
import { eq } from "drizzle-orm";
import { buildApp } from "../src/app.ts";
import { calendarEvents, reminders, visitInfos } from "../src/db/schema.ts";
import { DEMO, seedDemo } from "../src/db/seed.ts";
import { loadEnv } from "../src/env.ts";
import type { Ctx } from "../src/services/context.ts";

/** 展示資料加上測試用的當天行程：10:00 回診（走路到安心紀念醫院）、15:00 唱歌班。展示資料本身的行程都在 2027 年 */
export async function seedForTest(ctx: Ctx, date: string | null) {
  await seedDemo(ctx);
  if (!date) return;
  // 喝水提醒有自己的測試，其他測試不要被它插隊
  await ctx.db.delete(reminders).where(eq(reminders.kind, "water"));
  // 展示資料沒有每天固定的提醒；這裡加三餐和吃藥，測試提醒、延後、通知家屬的流程
  const all = [0, 1, 2, 3, 4, 5, 6];
  const reminder = (kind: "medication" | "meal", title: string, time: string, detail = "", prepMinutes = 0) => ({ elderId: DEMO.elderId, kind, title, time, weekdays: all, detail, prepMinutes, enabled: true });
  await ctx.db.insert(reminders).values([
    reminder("meal", "早餐", "07:00"), reminder("medication", "早上的藥", "08:00", "醫師開的藥 1 顆，配溫開水", 10),
    reminder("meal", "午餐", "12:00"), reminder("meal", "晚餐", "17:00"), reminder("medication", "晚上的藥", "18:00", "醫師開的藥 1 顆，飯後吃", 10),
  ]);
  await ctx.db.insert(calendarEvents).values([
    { id: "demo-visit", elderId: DEMO.elderId, title: "定期回診", type: "visit", date, time: "10:00", note: "", placeId: "demo-mock-hospital", address: null, category: "medical" },
    { id: "demo-sing", elderId: DEMO.elderId, title: "長青唱歌班", type: "community", date, time: "15:00", note: "", placeId: "demo-mock-community", address: null, category: "social", bring: ["水壺"] },
  ]);
  await ctx.db.insert(visitInfos).values({ eventId: "demo-visit", hospital: "安心紀念醫院", department: "神經內科", room: "第 5 診間", doctor: "林", bring: ["健保卡", "藥單"] });
}

/** testEvents 為 false 時只有展示資料（2026 年 12 月、2027 年 1–3 月的活動），不加測試用的當天行程與每天的三餐、吃藥提醒 */
export async function harness(date = "2026-03-02", time = "06:30", testEvents = true, extraEnv: Record<string, string> = {}) {
  const env = loadEnv({
    DATABASE_URL: process.env.TEST_DATABASE_URL ?? "memory", DATA_DIR: mkdtempSync(join(tmpdir(), "memo-test-")), WEB_DIST: "/nonexistent",
    SEED_DEMO: "false", DEMO_TOOLS: "true", AI_PROVIDER: "mock", MAPS_PROVIDER: "mock", SMS_PROVIDER: "mock", LINE_PROVIDER: "mock", EMAIL_PROVIDER: "mock", STORAGE_PROVIDER: "local",
    ...extraEnv,
  });
  const { app, ctx, scheduler } = await buildApp(env);
  ctx.clock.jumpTo(twDateTime(date, time));
  await seedForTest(ctx, testEvents ? date : null);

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
    /** 時鐘跳很遠時登入會過期，重新登入兩端 */
    relogin: async () => {
      cookies.elder = await login("/api/auth/pin", { deviceCode: DEMO.deviceCode, pin: DEMO.pin });
      cookies.family = await login("/api/auth/family", { email: DEMO.email, password: DEMO.password });
    },
    close: () => app.close(),
  };
}
export type Harness = Awaited<ReturnType<typeof harness>>;
