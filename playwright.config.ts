import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

const PORT = 8790;
export default defineConfig({
  testDir: "e2e",
  // 所有測試共用同一位展示長者與同一個可快轉的時鐘，必須依序執行
  workers: 1,
  fullyParallel: false,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`, locale: "zh-TW", timezoneId: "Asia/Taipei", viewport: { width: 1280, height: 764 }, trace: "retain-on-failure",
    launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
  },
  webServer: {
    command: "npm run build && node apps/api/dist/index.js",
    url: `http://127.0.0.1:${PORT}/api/health`,
    timeout: 120_000,
    env: { PORT: String(PORT), HOST: "127.0.0.1", NODE_ENV: "test", DATABASE_URL: "memory", DATA_DIR: mkdtempSync(join(tmpdir(), "memo-e2e-")), DEMO_TOOLS: "true", SEED_DEMO: "true", LOG_LEVEL: "warn" },
  },
});
