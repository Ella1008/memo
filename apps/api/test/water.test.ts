import { parseReminder, parseWater, WATER_TIMES } from "@memo/shared";
import { afterEach, beforeEach, expect, it } from "vitest";
import { harness, type Harness } from "./helpers.ts";

let h: Harness;
beforeEach(async () => { h = await harness("2026-11-02", "08:00", false); });
afterEach(() => h.close());
const answer = async (intent: string) => {
  const o = await h.current();
  return (await h.call("elder", "POST", `/occurrences/${o.id}/respond`, { intent, transcript: "", via: "button" })).body.say as string;
};
const waterNotes = async () => ((await h.call("family", "GET", "/notifications")).body as { title: string }[]).filter((n) => /喝水/.test(n.title));

it("聽得懂喝水的回答；吃藥時說「水喝了」不會被當成吃了藥", () => {
  expect(["喝了", "我喝過了", "好", "等一下", "還沒喝", "不想喝", "我不渴", "今天天氣好"].map(parseWater)).toEqual(["done", "done", "done", "later", "later", "unsure", "unsure", "unknown"]);
  expect(parseReminder("水喝了")).toBe("unknown");
});
it("時間到提醒喝水；喝了、不想喝、等一下都不會通知家人，報告只記次數", async () => {
  await h.at("2026-11-02", "09:30");
  expect(await h.current()).toMatchObject({ kind: "water", title: "喝水", needsResponse: true });
  expect((await h.current()).speech).toContain("喝幾口水");
  expect(await answer("done")).toContain("有喝水真好");
  await h.at("2026-11-02", "11:00");
  expect(await answer("unsure")).toContain("現在不喝沒關係");
  await h.at("2026-11-02", "14:00");
  expect(await answer("later")).toContain("再叫您");
  await h.pass(600);
  expect(await answer("later")).toBe("好，想喝的時候再喝。");
  await h.pass(900);
  expect(await h.current()).toBeNull();
  expect(await waterNotes()).toHaveLength(0);
  const r = (await h.call("family", "GET", "/reports/2026-11-02")).body;
  expect(r.overview.status).toContain("喝水 1/3 次有回應喝了");
  expect(r.overview.attention).toEqual([]);
});
it("連續三次沒回應才通知家人一次", async () => {
  for (const [i, t] of WATER_TIMES.slice(0, 4).entries()) {
    await h.at("2026-11-02", t);
    expect((await h.current()).kind).toBe("water");
    await h.pass(91);
    expect(new Set((await waterNotes()).map((n) => n.title)).size).toBe(i >= 2 ? 1 : 0);
  }
  expect((await h.call("family", "GET", "/reports/2026-11-02")).body.overview.attention).toContain("喝水提醒有 4 次沒有回應");
});
it("米莫沒開機錯過喝水，不通知家人", async () => {
  await h.at("2026-11-02", "09:00");
  await h.pass(3600);
  expect(await h.current()).toBeNull();
  expect(await waterNotes()).toHaveLength(0);
});
