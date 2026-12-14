import { expect, test } from "@playwright/test";
import { answerAll, elder, mapsDown, quiet, reset } from "./helpers.ts";

const start = async (page: import("@playwright/test").Page) => {
  await page.goto("/elder/go");
  await page.mouse.click(640, 755);
  await page.getByTestId("plan").first().getByRole("button", { name: "開始帶路" }).click();
  await page.getByRole("button", { name: "是，帶我去" }).click();
  await expect(page.getByTestId("step-text")).toBeVisible();
};

test.beforeEach(async ({ context, page }) => {
  await quiet(context);
  await context.addInitScript(() => localStorage.setItem("memo.geo", "device")); // 用瀏覽器定位，不用模擬走路
  await reset(page, "08:30");
  await elder(page);
  await answerAll(page);
});

test("沒有定位權限：說明原因，照樣可以一步一步走", async ({ page }) => {
  await start(page);
  await expect(page.locator(".guide")).toContainText("米莫不能看您的位置");
  await page.getByRole("button", { name: "好了，下一步" }).click();
  await expect(page.getByTestId("step-count")).toHaveText("第 2 / 4 步");
});

test("帶路途中斷線：步驟還在，可以直接打電話", async ({ context, page }) => {
  await start(page);
  await context.setOffline(true);
  await expect(page.locator(".guide")).toContainText("現在沒有網路", { timeout: 30_000 });
  await page.getByRole("button", { name: "好了，下一步" }).click();
  await expect(page.getByTestId("step-text")).toHaveText("看到紅綠燈，等綠燈再過馬路");
  await page.getByRole("button", { name: "我迷路了" }).click();
  await expect(page.getByRole("heading", { name: "現在沒有網路，請直接打電話" })).toBeVisible();
  await expect(page.getByRole("link", { name: "打給女兒" })).toHaveAttribute("href", "tel:0900000001");
  await context.setOffline(false);
  // 網路恢復後，剛才的求助會自動送出
  await expect(page.getByRole("heading", { name: "已經通知家人" })).toBeVisible({ timeout: 30_000 });
});

test("地圖服務故障：仍有出發時間與家屬寫的走法", async ({ page }) => {
  await mapsDown(page, true);
  await start(page);
  await expect(page.getByTestId("step-text")).toHaveText("出門往右走，走到土地公廟");
  await expect(page.locator('[data-marker="dest"]')).toBeVisible(); // 沒有路線，但仍標出目的地
  await page.getByRole("button", { name: "好了，下一步" }).click();
  await expect(page.getByTestId("step-count")).toHaveText("第 2 / 4 步");
});

test("真實定位介面：走偏會重新規劃，到目的地 30 公尺內判定抵達", async ({ context, page }) => {
  await context.grantPermissions(["geolocation"]);
  const places = (await (await page.request.get("/api/family/places")).json()) as { id: string; lat: number; lng: number }[];
  const home = places.find((p) => p.id === "demo-mock-home")!, hospital = places.find((p) => p.id === "demo-mock-hospital")!;
  const at = (p: { lat: number; lng: number }) => context.setGeolocation({ latitude: p.lat, longitude: p.lng, accuracy: 8 });
  await at(home);
  await start(page);
  await expect(page.locator('[data-marker="me"]')).toBeVisible();
  // 連續幾次定位都離開路線才算走偏，避免訊號飄移造成誤判
  for (let i = 0; i < 6; i++) { await at({ lat: home.lat - 0.0015 - i * 0.00002, lng: home.lng - 0.0015 }); await page.waitForTimeout(700); }
  await expect(page.locator(".guide")).toContainText("重新找好路了");
  for (let i = 0; i < 6; i++) { await at({ lat: hospital.lat + i * 0.00001, lng: hospital.lng }); await page.waitForTimeout(700); }
  await expect(page.getByTestId("arrived")).toContainText("安心紀念醫院");
});

test("沒有網路時重新開機：行程、走法和電話都還在", async ({ context, page }) => {
  await page.goto("/elder/go");
  await expect(page.getByTestId("plan").first()).toBeVisible();
  await page.reload(); // 第二次載入後，程式外殼已由 service worker 存下
  await expect(page.getByTestId("plan").first()).toBeVisible();
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === "activated");
  await page.reload();
  await page.waitForFunction(() => ["contacts", "plans", "places"].every((k) => localStorage.getItem(`memo.cache.${k}`)));
  await context.setOffline(true);
  await page.goto("/elder/go");
  await page.mouse.click(640, 755);
  await expect(page.locator(".bar-status")).toContainText("沒有網路");
  await page.getByRole("button", { name: "開始帶路" }).first().click();
  await expect(page.getByTestId("step-text")).toHaveText("出門往右走，走到土地公廟");
  await expect(page.locator(".guide")).toContainText("現在沒有網路");
});
