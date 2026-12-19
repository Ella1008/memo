import { parsePhoto, photoFits } from "@memo/shared";
import { afterEach, beforeEach, expect, it } from "vitest";
import { calendarEvents } from "../src/db/schema.ts";
import { DEMO } from "../src/db/seed.ts";
import { photoRecords, files } from "../src/db/schema.ts";
import { harness, type Harness } from "./helpers.ts";

const D = "2026-12-16"; // 10:00 椅子伸展操、15:00 長青唱歌班
let h: Harness;
beforeEach(async () => { h = await harness(D, "08:00", false); });
afterEach(() => h.close());
const answer = async (intent: string) => (await h.call("elder", "POST", `/occurrences/${(await h.current()).id}/respond`, { intent, transcript: "", via: "button" })).body.say as string;
const notes = async () => ((await h.call("family", "GET", "/notifications")).body as { title: string }[]).map((n) => n.title);

it("聽得懂要不要拍；看診、洗澡、午睡不問", () => {
  expect(["好", "好啊拍吧", "拍一張", "幫我拍照", "等一下", "不要", "不用了", "不拍", "今天天氣好"].map(parsePhoto)).toEqual(["done", "done", "done", "done", "later", "unsure", "unsure", "unsure", "unknown"]);
  expect(["搓湯圓", "洗澡", "午睡", "牙科看診"].map((title) => photoFits({ title, category: "life" }))).toEqual([true, false, false, false]);
  expect(photoFits({ title: "追蹤", category: "medical" })).toBe(false);
});
it("活動開始 10 分鐘後問一次；不想拍就不再問，也不通知家人", async () => {
  await h.at(D, "10:09");
  expect(await h.current()).toBeNull();
  await h.at(D, "10:10");
  expect(await h.current()).toMatchObject({ kind: "photo_ask", title: "要不要拍一張？", needsResponse: true, lines: [{ label: "活動", value: "椅子伸展操" }] });
  expect(await answer("unsure")).toBe("好，那我們不拍。");
  await h.pass(120);
  expect(await h.current()).toBeNull();
  expect(await notes()).toEqual([]);
});
it("等一下只會再問一次；沒有回應不通知、不列入要留意", async () => {
  await h.at(D, "10:10");
  expect(await answer("later")).toContain("再叫您");
  await h.pass(600);
  expect((await h.current()).kind).toBe("photo_ask");
  expect(await answer("later")).toContain("這次先不拍");
  await h.pass(600);
  expect(await h.current()).toBeNull();
  await h.at(D, "15:10");
  expect((await h.current()).kind).toBe("photo_ask");
  await h.pass(91);
  expect(await h.current()).toBeNull();
  expect((await notes()).filter((t) => /拍/.test(t))).toEqual([]);
  const r = (await h.call("family", "GET", `/reports/${D}`)).body;
  expect(JSON.stringify(r)).not.toContain("要不要拍");
});
it("說不參加或活動開始後已經拍過，就不問；米莫沒開機錯過也不通知", async () => {
  const id = ((await h.call("elder", "GET", "/calendar?month=2026-12")).body as { id: string; date: string; time: string }[]).find((e) => e.date === D && e.time === "10:00")!.id;
  expect((await h.call("elder", "POST", `/activities/${id}`, { status: "skipped" })).status).toBe(200);
  await h.at(D, "10:10");
  expect(await h.current()).toBeNull();
  await h.at(D, "15:05");
  const [f] = await h.ctx.db.select().from(files).limit(1);
  await h.ctx.db.insert(photoRecords).values({ elderId: DEMO.elderId, fileId: f!.id, createdAt: h.ctx.clock.now() });
  await h.at(D, "15:10");
  expect(await h.current()).toBeNull();
  await h.ctx.db.insert(calendarEvents).values({ elderId: DEMO.elderId, title: "畫畫", type: "other", date: D, time: "18:00", note: "", category: "life" });
  await h.at(D, "17:00");
  await h.pass(2 * 3600);
  expect((await notes()).filter((t) => /拍/.test(t))).toEqual([]);
});
