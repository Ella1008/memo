import { expect, type BrowserContext, type Page } from "@playwright/test";

const post = async (p: Page, url: string, data?: unknown) => {
  const r = await p.request.post(`/api${url}`, { data: data ?? {} });
  expect(r.ok(), `${url} → ${r.status()} ${await r.text()}`).toBe(true);
};
export const twToday = (offset = 0) => new Date(Date.now() + offset * 86400_000).toLocaleDateString("sv", { timeZone: "Asia/Taipei" });

/** 還原展示資料並把時間設在某一刻 */
export async function reset(p: Page, time = "06:30", date = twToday()) {
  await post(p, "/auth/family", { email: "family@example.com", password: "memo-demo" });
  // 展示行程是相對「今天」排的，要先把日期調對再重設
  await clock(p, time, date);
  await post(p, "/family/reset-demo");
  await post(p, "/dev/maps", { down: false });
}
export const clock = (p: Page, time: string, date = twToday(), second = 0) => post(p, "/dev/clock", { date, time, second });
export const mapsDown = (p: Page, down: boolean) => post(p, "/dev/maps", { down });

/** 靜音：不等語音念完，其他流程完全一樣 */
export async function quiet(c: BrowserContext) {
  await c.addInitScript(() => localStorage.setItem("memo.speech", "silent"));
}
export async function elder(p: Page, path = "") {
  await post(p, "/auth/pin", { deviceCode: "demo", pin: "1234" });
  await p.goto(`/elder${path}`);
  const wake = p.getByRole("button", { name: "點一下，叫醒米莫" });
  if (await wake.isVisible().catch(() => false)) await wake.click();
  await expect(p.getByTestId("clock")).toBeVisible();
}
/** 等米莫開始聽，再「說」一句話 */
export async function hear(p: Page, text: string) {
  await expect(p.locator(".voice-state.is-listening").first()).toBeVisible();
  await p.evaluate((t) => window.dispatchEvent(new CustomEvent("memo:hear", { detail: t })), text);
}
/** 一個一個回應完目前排隊中的提醒 */
export async function answerAll(p: Page, until?: RegExp) {
  const box = p.getByTestId("occurrence");
  for (let i = 0; i < 12; i++) {
    const shown = await box.waitFor({ state: "visible", timeout: 5000 }).then(() => true, () => false);
    if (!shown) return;
    const title = await box.getByRole("heading").innerText();
    if (until?.test(title)) return;
    await box.getByRole("button").first().click({ timeout: 3000 }).catch(() => {});
    await expect(box.getByRole("heading").filter({ hasText: title })).toHaveCount(0);
  }
}
