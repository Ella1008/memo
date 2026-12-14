import { expect, test } from "@playwright/test";
import { answerAll, clock, elder, hear, quiet, reset, twToday } from "./helpers.ts";

test("家屬建立地點與行程 → 長者端提醒出門 → 語音帶路 → 偏離重新規劃 → 抵達", async ({ context, page: family }) => {
  test.slow();
  await quiet(context);
  await reset(family, "18:30");
  const memo = await context.newPage();
  await elder(memo, "/go");

  // 家屬：輸入地址、選建議、確認地圖位置、寫走法
  await family.goto("/family/places");
  await family.getByRole("button", { name: "新增地點" }).click();
  const dialog = family.getByRole("dialog");
  await dialog.getByLabel("類型").selectOption("other");
  await dialog.getByLabel("地址或地點名稱").fill("市場");
  await dialog.getByRole("list", { name: "地點建議" }).getByRole("button").first().click();
  await expect(dialog.locator('[data-marker="dest"]')).toBeVisible();
  await expect(dialog.getByLabel("地址或地點名稱")).toHaveValue(/市場示範路 3 號/);
  await dialog.getByLabel("名稱", { exact: true }).or(dialog.getByLabel(/^名稱/)).first().fill("東門市場");
  await dialog.getByLabel("走法說明").fill("出門往左走，走到便利商店\n等綠燈，過馬路\n看到紅色招牌就是市場");
  await dialog.getByRole("button", { name: "儲存地點" }).click();
  await expect(dialog).toBeHidden();

  // 長者端沒有重新整理就看得到新地點
  await expect(memo.getByRole("button", { name: "東門市場" })).toBeVisible();

  // 家屬：明天下午兩點去市場
  await family.goto("/family/calendar");
  await family.getByRole("button", { name: "新增行程", exact: true }).click();
  await dialog.getByLabel("類型").selectOption("other");
  await dialog.getByLabel("名稱").fill("逛市場");
  await dialog.getByLabel("日期").fill(twToday(1));
  await dialog.getByLabel("時間").fill("14:00");
  await dialog.getByLabel(/^地點/).selectOption({ label: "東門市場（其他）" });
  await dialog.getByRole("button", { name: "儲存行程" }).click();
  await expect(dialog).toBeHidden();

  // 隔天 07:00：今天怎麼去出現這個行程
  await clock(memo, "07:00", twToday(1));
  await answerAll(memo);
  await memo.goto("/elder/go");
  await memo.mouse.click(640, 755);
  const plan = memo.getByTestId("plan").filter({ hasText: "逛市場" });
  await expect(plan).toContainText("下午2點");
  await expect(plan).toContainText("出門往左走，走到便利商店");
  const depart = await plan.getByTestId("depart").innerText();
  expect(depart).toMatch(/^下午1點/);

  // 到出發時間自動跳出，用說的回答
  const plans = (await (await memo.request.get("/api/elder/travel/today")).json()) as { title: string; departTime: string }[];
  await clock(memo, plans.find((x) => x.title === "逛市場")!.departTime, twToday(1));
  await answerAll(memo, /該出門囉/);
  await expect(memo.getByTestId("occurrence")).toContainText("東門市場");
  await hear(memo, "好，我知道了");
  await expect(memo.getByTestId("occurrence")).toBeHidden();
  await family.goto("/family/notifications");
  await expect(family.getByRole("table")).toContainText("東門市場");

  // 用說的指定目的地：先確認，回答「是」才帶路
  await memo.goto("/elder/go");
  await memo.mouse.click(640, 755);
  await memo.getByRole("button", { name: "說要去哪裡" }).click();
  await hear(memo, "帶我去東門市場");
  await expect(memo.getByTestId("confirm-say")).toContainText("您是要去東門市場嗎");
  await hear(memo, "是");

  // 一步一頁，優先用家屬寫的走法
  await memo.getByRole("button", { name: "示範工具" }).click();
  await memo.getByRole("button", { name: "停下腳步" }).click();
  await expect(memo.getByTestId("step-text")).toHaveText("出門往左走，走到便利商店");
  await expect(memo.getByTestId("step-count")).toHaveText("第 1 / 3 步");
  await hear(memo, "好了");
  await expect(memo.getByTestId("step-count")).toHaveText("第 2 / 3 步");
  await hear(memo, "再說一次");
  await expect(memo.getByTestId("step-count")).toHaveText("第 2 / 3 步");

  // 走偏 → 重新規劃
  await memo.getByRole("button", { name: "走錯路" }).click();
  await expect(memo.locator(".guide")).toContainText("重新找好路了");
  await expect(memo.getByTestId("step-count")).toContainText("第 1 /");

  // 走到目的地附近自動判定抵達
  await memo.getByRole("button", { name: "停下腳步" }).click();
  await memo.getByRole("button", { name: "走快一點" }).click();
  await expect(memo.getByTestId("arrived")).toContainText("東門市場", { timeout: 60_000 });

  await family.goto("/family/trips");
  await expect(family.getByRole("article").first()).toContainText("已抵達（系統判定）");
  await expect(family.getByRole("article").first()).toContainText("偏離路線");
});

test("出門提醒沒有任何回應：90 秒後記成未回應並通知照護者", async ({ context, page }) => {
  test.setTimeout(180_000);
  await quiet(context);
  await reset(page, "09:00");
  await elder(page);
  await answerAll(page);
  await clock(page, "09:30");
  await answerAll(page, /該出門囉/);
  await expect(page.getByTestId("occurrence")).toContainText("我先請家人關心您一下", { timeout: 110_000 });
  await expect(page.getByTestId("occurrence")).toBeHidden();
  await page.goto("/family");
  await expect(page.locator("li.attention").filter({ hasText: "安心紀念醫院" })).toContainText("未回應");
  await page.goto("/family/notifications");
  await expect(page.getByRole("table")).toContainText("沒有回應");
});

test("「帶我去看醫生」會先確認；說不是就不出發；聽不清楚不亂猜", async ({ context, page }) => {
  await quiet(context);
  await reset(page, "08:30");
  await elder(page, "/go");
  await answerAll(page);
  await page.goto("/elder/go");
  await page.mouse.click(640, 755);
  const ask = async (t: string) => { await page.getByRole("button", { name: "說要去哪裡" }).click(); await hear(page, t); };
  await ask("帶我去看醫生");
  await expect(page.getByTestId("confirm-say")).toContainText("您是要去安心紀念醫院嗎");
  await hear(page, "不是");
  await expect(page.getByTestId("confirm-say")).toBeHidden();
  expect(page.url()).not.toContain("/nav/");
  await ask("那個那個");
  await expect(page.getByRole("button", { name: "說要去哪裡" })).toBeVisible();
  await expect(page.getByTestId("confirm-say")).toBeHidden();
  await ask("我想回家");
  await expect(page.getByTestId("confirm-say")).toContainText("家");
});
