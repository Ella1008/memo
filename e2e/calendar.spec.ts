import { expect, test } from "@playwright/test";
import { answerAll, clock, elder, quiet, reset } from "./helpers.ts";

const D = "2027-03-16"; // 星期二：10:00 翻閱學生時代相簿、15:00 欣賞校園今昔照片

test("行事曆：提醒跳出 → 打開照片（標示 AI 生成）→ 稍後、改回、完成、心情 → 家屬看到紀錄", async ({ context, page }) => {
  test.slow();
  await quiet(context);
  await reset(page, "09:50", D, false);
  await elder(page, "/calendar");
  await answerAll(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("2027年3月");
  await expect(page.locator("#cal-day-title")).toHaveText("今天　3月16日 星期二");
  const cards = page.locator("article.act");
  await expect(cards).toHaveCount(2);
  const first = cards.filter({ hasText: "翻閱學生時代相簿" });
  await expect(first.locator(".cat")).toHaveText("懷舊");
  await expect(first.locator(".act-status")).toHaveText("下一個");
  await expect(page.locator(".cal-note")).toContainText("不是手機的背景通知");

  // 提醒前 5 分鐘跳出，有直接打開照片的按鈕
  await clock(page, "09:54", D, 55);
  const box = page.getByTestId("occurrence");
  await expect(box.getByRole("heading")).toHaveText("翻閱學生時代相簿");
  await box.getByRole("button", { name: "看學生時代的照片" }).click();
  await expect(page).toHaveURL(/\/elder\/memory\/school$/);
  await expect(page.locator(".ai-tag")).toHaveText("AI生成・懷舊情境示意圖");

  // 卡片上的按鈕
  await page.goto("/elder/calendar");
  await first.getByRole("button", { name: "稍後提醒" }).click();
  await expect(first.locator(".act-status")).toHaveText("已延後");
  await first.getByRole("button", { name: "改回來" }).click();
  await expect(first.locator(".act-status")).toHaveText("下一個");
  await first.getByRole("button", { name: "完成了" }).click();
  await expect(first.locator(".act-status")).toContainText("已完成");
  await first.getByRole("button", { name: "全程參與" }).click();
  await first.getByRole("button", { name: /很開心/ }).click();
  await expect(first.getByRole("button", { name: /很開心/ })).toHaveAttribute("aria-pressed", "true");
  await expect(cards.filter({ hasText: "欣賞校園今昔照片" }).locator(".act-status")).toHaveText("下一個");

  // 換月份、點日期：1/14 回診，要帶的東西可以勾
  await page.getByRole("button", { name: "上個月" }).click();
  await page.getByRole("button", { name: "上個月" }).click();
  await page.getByRole("button", { name: /^1月14日 星期四/ }).click();
  const visit = cards.filter({ hasText: "神經內科" });
  await expect(visit).toContainText("臺北醫學大學附設醫院（北醫附醫）");
  await expect(visit.locator(".cat")).toHaveText("醫療");
  await expect(visit.getByRole("checkbox")).toHaveText(["健保卡", "目前用藥清單", "日常照護紀錄本", "手機"]);
  await expect(visit.getByRole("button", { name: "稍後提醒" })).toHaveCount(0); // 過去的日子不能延後
  await visit.getByRole("checkbox", { name: "健保卡" }).click();
  await expect(visit.getByRole("checkbox", { name: "健保卡" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "回到今天" }).click();
  await expect(page.locator("#cal-day-title")).toContainText("今天");

  // 家屬：活動紀錄看得到長者按的，也可以補註記
  await page.goto("/family/activities");
  await expect(page.getByLabel("月份", { exact: true })).toHaveValue("2027-03");
  const row = page.getByRole("row").filter({ hasText: "翻閱學生時代相簿" });
  await expect(row).toContainText("已完成");
  await expect(row).toContainText("長者按的");
  await expect(row).toContainText("全程參與");
  await expect(row).toContainText("很開心");
  await row.getByRole("button", { name: /編輯/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("照護者註記").fill("看照片時說了很多學校的事");
  await dialog.getByRole("button", { name: "儲存紀錄" }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText("看照片時說了很多學校的事");
  await expect(row).toContainText("照護者填的");

  // 回診照護紀錄：新增、刪除
  await page.goto("/family/care-records");
  await expect(page.locator(".next-visit")).toHaveCount(0); // 3/11 回診已經過了
  await page.getByRole("button", { name: "新增紀錄" }).click();
  await dialog.getByLabel("記憶").fill("忘記早餐吃過了，提醒後想起來");
  await dialog.getByLabel("睡眠").fill("半夜醒來一次");
  await dialog.getByRole("button", { name: "儲存紀錄" }).click();
  const card = page.locator(".care-card");
  await expect(card).toContainText("忘記早餐吃過了");
  await card.getByRole("button", { name: "刪除" }).click();
  await card.getByRole("button", { name: "確定刪除" }).click();
  await expect(card).toHaveCount(0);
});

test("示範工具選日期：3/17 唱歌班前 30 分鐘提醒，要帶水壺和歌本", async ({ context, page }) => {
  await quiet(context);
  await reset(page, "08:00", D, false);
  await elder(page);
  await answerAll(page);
  await page.getByRole("button", { name: "示範工具" }).click();
  await page.getByRole("button", { name: "3/17 唱歌班" }).click();
  await expect(page).toHaveURL(/\/elder\/calendar$/);
  const box = page.getByTestId("occurrence");
  await expect(box.getByRole("heading")).toHaveText("長青唱歌班");
  await expect(box).toContainText("水壺、歌本");
  await expect(box).toContainText("長青社區活動中心");
  await answerAll(page);
  // 唱歌班有地點，接著示範出門提醒
  await page.getByRole("button", { name: "該出門了" }).click();
  await expect(box.getByRole("heading")).toContainText("該出門囉！");
  await expect(box).toContainText("長青社區活動中心");
});

test("小遊戲：配對全部找到、拼圖可以交換", async ({ context, page }) => {
  await quiet(context);
  await reset(page, "10:00", D, false);
  await elder(page, "/games/match");
  await answerAll(page);
  await page.goto("/elder/games/match");
  const cards = page.locator(".match .card");
  await expect(cards).toHaveCount(8);
  const names = await cards.evaluateAll((xs) => xs.map((x) => x.getAttribute("aria-label")!));
  for (const name of new Set(names)) {
    const same = page.locator(".match .card").filter({ has: page.locator(`span:text-is("${name}")`) });
    await same.nth(0).click();
    await same.nth(1).click();
  }
  await expect(page.locator(".game-line")).toHaveText("全部配好了，好厲害！要再玩一次嗎？");
  await page.getByRole("button", { name: "數字" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("配對遊戲：數字和國字");

  await page.goto("/elder/games/puzzle");
  await expect(page.locator(".piece")).toHaveCount(6);
  await page.locator(".piece").nth(0).click();
  await page.locator(".piece").nth(1).click();
  await expect(page.locator(".game-line")).toContainText(/塊已經放對了|拼好了/);
});

test("示範工具：從臺北醫學大學模擬走到北醫附醫，到了會說到了", async ({ context, page }) => {
  await quiet(context);
  await reset(page, "08:00", D, false);
  await elder(page);
  await answerAll(page);
  await page.getByRole("button", { name: "示範工具" }).click();
  await page.getByRole("button", { name: "走快一點" }).click();
  await page.getByRole("button", { name: "北醫大走到北醫附醫" }).click();
  await expect(page).toHaveURL(/\/elder\/nav\//);
  await expect(page.getByTestId("step-text")).toHaveText("直走，大約走 50 公尺");
  await expect(page.getByText("模擬走路中")).toBeVisible();
  await expect(page.getByTestId("arrived")).toContainText("北醫附醫", { timeout: 20_000 });
});
