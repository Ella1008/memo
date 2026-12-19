import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { answerAll, clock, elder, quiet, reset } from "./helpers.ts";

const check = async (page: Page, name: string) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).exclude(".demo-open").analyze();
  expect.soft(r.violations.map((v) => `${name}｜${v.id}：${v.nodes.slice(0, 3).map((n) => `${n.target.join(" ")} ${n.any[0]?.message ?? ""}`).join("；")}`)).toEqual([]);
};

test("長者端：WCAG 檢查、字級、按鈕大小、不超出畫面", async ({ context, page }) => {
  test.slow();
  await quiet(context);
  await reset(page, "08:30");
  await page.goto("/elder");
  await check(page, "登入");
  await page.getByRole("button", { name: "輸入密碼" }).click();
  await check(page, "密碼");
  await elder(page);
  await answerAll(page);
  for (const path of ["", "/chat", "/memory", "/memory/childhood", "/memory/tunnel", "/songs", "/today", "/trend", "/reminders", "/family", "/mood", "/calendar", "/games/match", "/games/puzzle", "/photo", "/go", "/help", "/settings"]) {
    await page.goto(`/elder${path}`);
    await page.mouse.click(640, 755);
    await expect(page.locator(".stage h1, .home")).not.toHaveCount(0);
    if (path === "/songs") await page.getByRole("button", { name: /望春風/ }).click();
    await page.waitForTimeout(400);
    await check(page, path || "首頁");
    if (path === "/songs") {
      const [box, stage] = [await page.getByRole("button", { name: "最愛" }).last().boundingBox(), await page.locator(".stage").boundingBox()];
      expect.soft(box!.y + box!.height, "播放中，最下面的按鈕要在畫面內").toBeLessThanOrEqual(stage!.y + stage!.height);
    }
    const bad = await page.evaluate(() => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const stage = document.querySelector(".stage")!.getBoundingClientRect();
      const out: string[] = [];
      for (const e of document.querySelectorAll<HTMLElement>(".stage a, .stage button")) {
        const r = e.getBoundingClientRect();
        if (r.width && (r.height < 4 * rem - 1 || r.width < 4 * rem - 1)) out.push(`太小：${e.innerText || e.ariaLabel} ${Math.round(r.width)}×${Math.round(r.height)}`);
        if (r.right > stage.right + 1 || r.left < stage.left - 1) out.push(`超出畫面：${e.innerText}`);
      }
      for (const e of document.querySelectorAll<HTMLElement>(".stage *:not(svg *)")) {
        const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
        if (own && parseFloat(getComputedStyle(e).fontSize) < 1.25 * rem - 0.1) out.push(`字太小：${e.innerText}`);
      }
      return out;
    });
    expect.soft(bad, path || "首頁").toEqual([]);
  }
});

test("長者端全螢幕提醒通過 WCAG 檢查", async ({ context, page }) => {
  await quiet(context);
  await reset(page, "06:30");
  await elder(page);
  await answerAll(page);
  await clock(page, "07:00");
  await expect(page.getByTestId("occurrence")).toBeVisible();
  await check(page, "提醒");
});

test("家屬後台：WCAG 檢查與手機寬度", async ({ page }) => {
  test.slow();
  await page.goto("/family");
  await check(page, "登入");
  await reset(page, "12:30");
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ["", "/elder", "/care", "/calendar", "/activities", "/care-records", "/places", "/materials", "/trips", "/notifications", "/reports", "/interactions", "/cognition", "/privacy"]) {
      await page.goto(`/family${path}`);
      await expect(page.locator("main h1")).toBeVisible();
      await page.waitForTimeout(300);
      await check(page, `${width} ${path || "今天"}`);
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width} ${path} 不可以左右捲動`).toBeLessThanOrEqual(1);
    }
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/family/places");
  await page.getByRole("button", { name: "編輯" }).nth(1).click();
  await check(page, "編輯地點");
});
