import { expect, test } from "@playwright/test";
import { answerAll, clock, elder, hear, quiet, reset } from "./helpers.ts";

test("展示版重新打開要先登入，同一個分頁重新整理不用", async ({ context, page }) => {
  await context.addInitScript(() => localStorage.setItem("memo.speech", "silent"));
  await reset(page, "09:00", undefined, false);
  await page.request.post("/api/auth/pin", { data: { deviceCode: "demo", pin: "1234" } }); // 上次登入的憑證還在
  await page.goto("/elder");
  await expect(page.getByRole("button", { name: /看著我登入/ })).toBeVisible();
  await page.getByRole("button", { name: "輸入密碼" }).click();
  for (const d of "1234") await page.getByRole("button", { name: d, exact: true }).click();
  await page.getByRole("button", { name: "好了" }).click();
  await expect(page.getByTestId("clock")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("clock")).toBeVisible();
  const again = await context.newPage();
  await again.goto("/elder");
  await again.getByRole("button", { name: /看著我登入/ }).click();
  await expect(again.getByTestId("clock")).toBeVisible();
});

test("換下一張時不會留著上一張照片；可以回上一頁", async ({ context, page }) => {
  await quiet(context);
  await reset(page, "09:00", undefined, false);
  await elder(page);
  await answerAll(page);
  await page.getByRole("link", { name: "回憶時光" }).click();
  // 第二張之後的照片先卡住，模擬網路很慢
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  let n = 0;
  await page.route("**/api/files/**", async (r) => { if (n++ > 0) await gate; await r.continue(); });
  await page.getByRole("link", { name: /小時候/ }).click();
  const shown = page.locator("figure img:visible");
  const first = await shown.getAttribute("src");
  await page.getByRole("button", { name: "下一張" }).click();
  await expect(shown).not.toHaveAttribute("src", first!);
  await expect(page.getByText("照片正在打開…").locator("visible=true")).toBeVisible();
  release();
  await expect.poll(() => shown.evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth > 0)).toBe(true);
  await page.getByRole("button", { name: "回上一頁" }).click();
  await expect(page.getByRole("heading", { name: "回憶時光" })).toBeVisible();
  await page.getByRole("button", { name: "回上一頁" }).click();
  await expect(page.locator(".home")).toBeVisible();
});

test("長者端看得到今日摘要與認知趨勢", async ({ context, page }) => {
  await quiet(context);
  await reset(page, "09:00", undefined, false);
  await elder(page);
  await answerAll(page);
  await page.request.post("/api/elder/moods", { data: { mood: "good", note: "" } });
  await page.getByRole("link", { name: "今日摘要" }).click();
  await expect(page.locator(".summary-text")).toContainText("心情");
  await page.getByRole("link", { name: "認知趨勢" }).click();
  await expect(page.locator(".trend circle")).toHaveCount(12);
  await page.getByRole("button", { name: "語速" }).click();
  await page.getByRole("link", { name: "回首頁" }).click();
  await expect(page.locator(".home")).toBeVisible();
});

test("喝水提醒：跳出來、按喝了就收起，家屬後台看得到", async ({ context, page }) => {
  await quiet(context);
  await reset(page, "09:29", undefined, false);
  await elder(page);
  await clock(page, "09:30");
  const box = page.getByTestId("occurrence");
  await expect(box).toContainText("喝水");
  await expect(box.getByRole("button", { name: "現在不想喝" })).toBeVisible();
  await box.getByRole("button", { name: "喝了" }).click();
  await expect(box).toBeHidden();
  await page.goto("/family/care");
  await expect(page.getByText("喝水", { exact: false }).first()).toBeVisible();
  await expect(page.locator(".list li").filter({ hasText: "喝水" })).toHaveCount(5);
});

test("聊天時連續咳嗽：米莫問是不是嗆到，記進今日摘要；示範今日摘要看得到聊天重點", async ({ context, page }) => {
  await quiet(context);
  await reset(page, "08:50", undefined, false);
  await elder(page);
  await answerAll(page);
  await page.request.post("/api/elder/consents", { data: { scope: "chat_summary", granted: true } });
  await page.getByRole("link", { name: "陪我聊天" }).click();
  await page.getByRole("button", { name: "國語" }).click();
  await expect(page.locator(".voice-state.is-listening")).toBeVisible();
  for (let i = 0; i < 3; i++) await page.evaluate(() => window.dispatchEvent(new Event("memo:cough")));
  await expect(page.getByText("是嗆到了嗎？", { exact: true })).toBeVisible();
  await expect(page.locator(".caption-memo")).toContainText("一直咳");
  await hear(page, "對，嗆到了");
  await expect(page.locator(".caption-memo")).toContainText("坐直");
  await expect(page.getByRole("link", { name: "好，找家人" })).toBeVisible();
  await page.getByRole("button", { name: "聊完了" }).click();
  await page.getByRole("link", { name: "回首頁" }).click();
  await page.getByRole("link", { name: "今日摘要" }).click();
  await expect(page.getByText("聊天時咳嗽約 3 次").last()).toBeVisible();
  await expect(page.getByText("聊天時說自己嗆到 1 次").last()).toBeVisible();
  await page.getByRole("button", { name: "示範工具" }).click();
  await page.getByRole("button", { name: "示範今日摘要" }).click();
  await expect(page.locator(".summary-chats")).toContainText("裁縫");
  if (process.env.SHOTS) { await page.getByRole("button", { name: "收起示範工具" }).click(); await page.waitForTimeout(800); await page.screenshot({ path: process.env.SHOTS + "/sample.png" }); }
  await page.goto("/family/reports");
  await expect(page.locator(".overview")).toContainText("滷肉");
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/sample-family.png" });
});
