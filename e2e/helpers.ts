import { expect, type BrowserContext, type Page } from "@playwright/test";

const post = async (p: Page, url: string, data?: unknown) => {
  const r = await p.request.post(`/api${url}`, { data: data ?? {} });
  expect(r.ok(), `${url} → ${r.status()} ${await r.text()}`).toBe(true);
};
export const twToday = (offset = 0) => new Date(Date.now() + offset * 86400_000).toLocaleDateString("sv", { timeZone: "Asia/Taipei" });

/**
 * 還原展示資料並把時間設在某一刻。
 * 展示行事曆在 2026 年 12 月與 2027 年 1–3 月；testEvents 為 true 時，另外在這一天加上測試用的 10:00 回診（走路到安心紀念醫院）和 15:00 唱歌班，
 * 以及每天的三餐、吃藥提醒（展示資料本身沒有每天固定的作息）
 */
export async function reset(p: Page, time = "06:30", date = twToday(), testEvents = true) {
  await post(p, "/auth/family", { email: "family@example.com", password: "memo-demo" });
  await clock(p, time, date);
  await post(p, "/family/reset-demo");
  await post(p, "/dev/maps", { down: false });
  if (!testEvents) return;
  // 喝水提醒有自己的測試，其他測試不要被它插隊
  const rules = (await (await p.request.get("/api/family/reminders")).json()) as { id: string; kind: string }[];
  for (const r of rules.filter((x) => x.kind === "water")) await p.request.delete(`/api/family/reminders/${r.id}`);
  const event = { note: "", address: null, visit: null, bring: [], remindMinutes: 5, speech: "" };
  await post(p, "/family/events", { ...event, title: "定期回診", type: "visit", date, time: "10:00", placeId: "demo-mock-hospital", category: "medical", visit: { hospital: "安心紀念醫院", department: "神經內科", room: "第 5 診間", doctor: "林", bring: ["健保卡", "藥單"] } });
  await post(p, "/family/events", { ...event, title: "長青唱歌班", type: "community", date, time: "15:00", placeId: "demo-mock-community", category: "social", bring: ["水壺"] });
  const weekdays = [0, 1, 2, 3, 4, 5, 6];
  for (const [kind, title, time, detail, prepMinutes] of [
    ["meal", "早餐", "07:00", "", 0], ["medication", "早上的藥", "08:00", "醫師開的藥 1 顆，配溫開水", 10],
    ["meal", "午餐", "12:00", "", 0], ["meal", "晚餐", "17:00", "", 0], ["medication", "晚上的藥", "18:00", "醫師開的藥 1 顆，飯後吃", 10],
  ] as const) await post(p, "/family/reminders", { kind, title, time, weekdays, detail, prepMinutes, enabled: true });
}
export const clock = (p: Page, time: string, date = twToday(), second = 0) => post(p, "/dev/clock", { date, time, second });
export const mapsDown = (p: Page, down: boolean) => post(p, "/dev/maps", { down });

/** 靜音：不等語音念完，其他流程完全一樣 */
export async function quiet(c: BrowserContext) {
  await c.addInitScript(() => {
    localStorage.setItem("memo.speech", "silent");
    sessionStorage.setItem("memo.unlocked", "1"); // 展示版每次打開都要先登入；登入流程在 elder-nav.spec.ts 另外測
    // 靜音時不需要「點一下，叫醒米莫」。瀏覽器換頁後是否算點過畫面不固定，會讓「叫醒」偶爾擋住測試要點的按鈕
    Object.defineProperty(navigator, "userActivation", { value: { hasBeenActive: true, isActive: true }, configurable: true });
  });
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
