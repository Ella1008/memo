import { expect, test, type BrowserContext } from "@playwright/test";
import { answerAll, clock, elder, hear, quiet, reset } from "./helpers.ts";

/** 模擬瀏覽器打不開鏡頭；window.camOk 設成 true 之後就恢復正常 */
const breakCamera = (c: BrowserContext, name: string) => c.addInitScript((n) => {
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (o) => {
    if (o?.video && !(window as unknown as { camOk?: boolean }).camOk) throw new DOMException("", n);
    return real(o);
  };
}, name);
const shot = async (page: import("@playwright/test").Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };

test("看著我登入：鏡頭被擋會說原因，允許後再試就能登入", async ({ context, page }) => {
  await context.addInitScript(() => localStorage.setItem("memo.speech", "silent"));
  await breakCamera(context, "NotAllowedError");
  await page.goto("/elder");
  await page.getByRole("button", { name: "看著我登入" }).click();
  await expect(page.getByRole("status").filter({ hasText: "瀏覽器沒有讓我用鏡頭" })).toBeVisible();
  await expect(page.getByText("改成「允許」")).toBeVisible();
  await shot(page, "cam-login");
  await page.evaluate(() => { (window as unknown as { camOk: boolean }).camOk = true; });
  await page.getByRole("button", { name: "再試一次" }).click();
  await expect(page.getByTestId("clock")).toBeVisible();
});

test("拍照記錄：鏡頭被占用會說原因，可以改選照片存進相簿，也可以再試一次", async ({ context, page }) => {
  await quiet(context);
  await breakCamera(context, "NotReadableError");
  await reset(page, "09:10", undefined, false);
  await elder(page);
  await answerAll(page);
  await page.goto("/elder/photo");
  await page.getByRole("button", { name: "好，拍吧" }).click();
  await expect(page.getByText("鏡頭被別的程式用走了。")).toBeVisible();
  await shot(page, "cam-photo");
  const png = await page.locator(".center-memo").screenshot();
  await page.locator(".photo-pick input").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "重拍" }).click();
  await page.evaluate(() => { (window as unknown as { camOk: boolean }).camOk = false; });
  await page.getByRole("button", { name: "好，拍吧" }).click();
  await page.locator(".photo-pick input").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "可以", exact: true }).click();
  await page.getByRole("button", { name: "散步" }).click();
  await page.getByRole("button", { name: "很好" }).click();
  await page.getByRole("link", { name: "看我的相簿" }).click();
  await expect(page.locator(".album-notes")).toContainText("散步");
  await page.getByRole("link", { name: "再拍一張" }).click();
  await page.getByRole("button", { name: "好，拍吧" }).click();
  await page.evaluate(() => { (window as unknown as { camOk: boolean }).camOk = true; });
  await page.getByRole("button", { name: "再試一次" }).click();
  await expect(page.getByAltText("剛剛拍的照片")).toBeVisible();
});

test("活動開始後米莫主動問要不要拍：說好就直接拍，相簿記下活動名稱", async ({ context, page }) => {
  await quiet(context);
  await reset(page, "10:05", "2026-12-16", false);
  await elder(page);
  await answerAll(page);
  await clock(page, "10:10", "2026-12-16");
  const box = page.getByTestId("occurrence");
  await expect(box.getByRole("heading")).toHaveText("要不要拍一張？");
  await expect(box).toContainText("椅子伸展操");
  await shot(page, "cam-ask");
  await hear(page, "好啊");
  await expect(page).toHaveURL(/\/elder\/photo$/);
  await page.getByRole("button", { name: "可以", exact: true }).click();
  await expect(page.locator(".big-line")).toHaveText("今天身體覺得怎麼樣？");
  await page.getByRole("button", { name: "很好" }).click();
  await page.getByRole("link", { name: "看我的相簿" }).click();
  await expect(page.locator(".album-notes")).toContainText("椅子伸展操");
  await page.goto("/elder/photo");
  await expect(page.getByRole("button", { name: "好，拍吧" })).toBeVisible();
});
