import { buildApp } from "./app.ts";
import { loadEnv } from "./env.ts";

const env = loadEnv();
const { app, ctx, scheduler, dbKind } = await buildApp(env, { level: process.env.LOG_LEVEL ?? "info", redact: ["req.headers.cookie", "req.headers.authorization"] });
await app.listen({ port: env.PORT, host: env.HOST });
scheduler.start();
app.log.info({ 資料庫: dbKind, AI: ctx.ai.name, 地圖: ctx.mapsProvider.simulated ? "mock" : "google", 示範工具: env.DEMO_TOOLS }, "米莫 API 已啟動");

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.once(sig, () => {
    // SSE 連線不會自己結束，先關掉才能正常停機
    app.server.closeAllConnections();
    void app.close().then(() => process.exit(0));
  });
}
