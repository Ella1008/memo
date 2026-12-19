import { parseChoke } from "@memo/shared";
import { afterEach, beforeEach, expect, it } from "vitest";
import { harness, type Harness } from "./helpers.ts";

let h: Harness;
beforeEach(async () => { h = await harness("2026-11-02", "09:00", false); });
afterEach(() => h.close());
const consent = (granted: boolean) => h.call("elder", "POST", "/consents", { scope: "chat_summary", granted });
const start = async () => (await h.call("elder", "POST", "/chats", { language: "國語" })).body as { id: string; hearCough: boolean };
const notes = async () => ((await h.call("family", "GET", "/notifications")).body as { title: string }[]).map((n) => n.title);

it("聽得懂是不是嗆到", () => {
  expect(["對，嗆到了", "嗆到", "對", "沒有嗆到", "沒事", "只是咳嗽", "今天天氣好"].map(parseChoke)).toEqual(["yes", "yes", "yes", "no", "no", "no", "unknown"]);
});
it("沒有同意就不聽、不記、不通知", async () => {
  const c = await start();
  expect(c.hearCough).toBe(false);
  expect((await h.call("elder", "POST", `/chats/${c.id}/cough`, { coughs: 2, choke: "yes" })).body).toEqual({ recorded: false });
  expect(await notes()).toEqual([]);
  const s = (await h.call("elder", "GET", "/summary")).body;
  expect(s.chats).toBeNull();
  expect(JSON.stringify(s)).not.toMatch(/咳|嗆/);
});
it("同意後：咳嗽次數、嗆到和聊天重點都進今日摘要；撤回後重點不再出現", async () => {
  await consent(true);
  const c = await start();
  expect(c.hearCough).toBe(true);
  await h.call("elder", "POST", `/chats/${c.id}/messages`, { text: "我年輕時在台南做裁縫" });
  for (let i = 0; i < 3; i++) await h.call("elder", "POST", `/chats/${c.id}/cough`, { coughs: 1 });
  await h.call("elder", "POST", `/chats/${c.id}/cough`, { choke: "yes" });
  expect(await notes()).toContain("王奶奶說剛剛嗆到了");
  await h.call("elder", "POST", `/chats/${c.id}/end`);
  expect((await h.call("elder", "POST", `/chats/${c.id}/cough`, { coughs: 1 })).status).toBe(409);
  const mine = (await h.call("elder", "GET", "/summary")).body;
  expect(mine.status).toContain("聊天時咳嗽約 3 次");
  expect(mine.attention).toContain("聊天時說自己嗆到 1 次");
  expect(mine.chats).toHaveLength(1);
  const r = (await h.call("family", "GET", "/reports/2026-11-02")).body;
  expect(r.chats).toEqual(mine.chats);
  expect(r.text).toContain("聊天重點：\n09:00");
  await new Promise((x) => setTimeout(x, 5));
  await consent(false);
  const after = (await h.call("family", "GET", "/reports/2026-11-02")).body;
  expect(after.chats).toBeNull();
  expect(after.text).not.toContain("聊天重點");
});
it("連續咳嗽問了沒回應，通知家人並列入要留意", async () => {
  await consent(true);
  const c = await start();
  await h.call("elder", "POST", `/chats/${c.id}/cough`, { choke: "no_answer" });
  expect(await notes()).toContain("王奶奶連續咳嗽，問了沒有回應");
  expect((await h.call("elder", "GET", "/summary")).body.attention).toContain("連續咳嗽，問是不是嗆到沒有回應 1 次");
});
it("示範今日摘要：按兩次也只有一份；沒登入不能用", async () => {
  await h.at("2026-11-02", "15:00");
  for (let i = 0; i < 2; i++) expect((await h.app.inject({ method: "POST", url: "/api/dev/sample-day", cookies: h.cookies.elder })).statusCode).toBe(200);
  const s = (await h.call("elder", "GET", "/summary")).body;
  expect(s.chats).toHaveLength(2);
  expect(s.status).toEqual(expect.arrayContaining(["聊天時咳嗽約 6 次", "喝水 2/3 次有回應喝了"]));
  expect(s.attention).toEqual(["聊天時說自己嗆到 1 次"]);
  expect(s.did).toContain("和米莫聊天 2 次");
  expect((await h.app.inject({ method: "POST", url: "/api/dev/sample-day" })).statusCode).toBe(401);
});
