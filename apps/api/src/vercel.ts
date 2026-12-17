import { randomBytes, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { buildApp } from "./app.ts";
import { loadEnv } from "./env.ts";

/**
 * Vercel 函式入口。
 * 沒有 DATABASE_URL 時是「展示模式」：資料在記憶體裡，函式閒置回收後就回到虛構長者的初始狀態。
 * 排程只在有人開著畫面時執行，所以這裡不適合真的拿來照顧長者，正式使用請看 docs/DEPLOY.md。
 */
async function start() {
  // 網頁由 Vercel 的 CDN 提供，函式只處理 /api
  const common = { TRUST_PROXY: "true", STREAM_MAX_SECONDS: "270", WEB_DIST: "/nonexistent" };
  const demo = {
    DATABASE_URL: "memory", DATA_DIR: "/tmp/memo", DEMO_TOOLS: "true", SEED_DEMO: "true",
    FILE_ENCRYPTION_KEY: randomBytes(32).toString("base64"), // 照片和資料庫一起消失，金鑰不用保留
  };
  const env = loadEnv(process.env.DATABASE_URL ? common : { ...common, ...demo });
  // 展示模式下每個分身各有一份資料庫，沒有共用的簽章金鑰時，登入會在換到另一個分身時失效
  if (!process.env.DATABASE_URL && !env.SESSION_SECRET) console.warn("沒有設定 SESSION_SECRET：登入只在同一個函式分身內有效");
  if (process.env.DATABASE_URL && env.STORAGE_PROVIDER !== "s3") throw new Error("Vercel 不保留本機檔案，使用資料庫時請同時設定 STORAGE_PROVIDER=s3");
  const { app, scheduler } = await buildApp(env, { level: process.env.LOG_LEVEL ?? "warn", redact: ["req.headers.cookie", "req.headers.authorization"] });
  await app.ready();
  scheduler.start();
  return app;
}

const instance = randomUUID().slice(0, 8);
let app: ReturnType<typeof start> | null = null;

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  app ??= start();
  try {
    const ready = await app;
    res.setHeader("x-memo-instance", instance);
    ready.server.emit("request", req, res);
  } catch (err) {
    app = null; // 下一個請求再試一次
    console.error("啟動失敗", err);
    res.statusCode = 500;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "系統正在啟動，請稍後再試。", code: "server" }));
  }
}
