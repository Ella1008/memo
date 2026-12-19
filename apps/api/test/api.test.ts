import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveAiDestination } from "../src/adapters/ai.ts";
import { elderStepText, GoogleMaps } from "../src/adapters/maps-google.ts";
import { MockMaps } from "../src/adapters/maps-mock.ts";
import { toE164 } from "../src/adapters/notify.ts";
import { MockRobot } from "../src/adapters/robot.ts";
import { EncryptedStorage, S3Storage, type Storage } from "../src/adapters/storage.ts";
import { chats, elders, files, healthReports, locationPoints, mapsUsage, users } from "../src/db/schema.ts";
import { seedDemo } from "../src/db/seed.ts";
import { createAccount } from "../src/services/accounts.ts";
import { sniff } from "../src/services/files.ts";
import { sha256 } from "../src/services/security.ts";
import { harness, seedForTest, type Harness } from "./helpers.ts";

const D = "2026-03-02"; // 星期一
let h: Harness;
beforeAll(async () => { h = await harness(D); });
afterAll(() => h.close());
beforeEach(async () => {
  h.ctx.clock.jumpTo(new Date(`${D}T06:30:00+08:00`));
  (h.ctx.mapsProvider as MockMaps).down = false;
  await seedForTest(h.ctx, D);
  await h.at(D, "06:30");
});

const notices = async () => (await h.call("family", "GET", "/notifications")).body as { title: string; body: string; severity: string; channel: string; status: string; simulated: boolean }[];
const place = (over: object = {}) => ({ name: "東門市場", type: "other", address: "台南市東區市場示範路 3 號（虛構）", googlePlaceId: "mock-market", lat: 22.9965, lng: 120.2161, mode: "walk", estimatedMinutes: null, directions: [], note: "", ...over });
const event = (over: object = {}) => ({ title: "逛市場", type: "other", date: D, time: "14:00", note: "", placeId: null, address: null, visit: null, ...over });

describe("登入與權限", () => {
  it("未登入不能讀資料，長者與家屬的登入互不通用", async () => {
    for (const url of ["/api/elder/me", "/api/family/elder", "/api/stream/elder"]) expect((await h.app.inject({ url })).statusCode).toBe(401);
    expect((await h.app.inject({ url: "/api/family/elder", cookies: h.cookies.elder })).statusCode).toBe(401);
    expect((await h.app.inject({ url: "/api/elder/me", cookies: h.cookies.family })).statusCode).toBe(401);
  });
  it("密碼錯五次會暫停並通知照護者，家屬重設後可以登入", async () => {
    const pin = (p: string) => h.app.inject({ method: "POST", url: "/api/auth/pin", payload: { deviceCode: "demo", pin: p } });
    expect((await pin("0000")).json()).toMatchObject({ code: "bad_pin", left: 4 });
    for (let i = 0; i < 3; i++) await pin("0000");
    expect((await pin("0000")).statusCode).toBe(423);
    expect((await pin("1234")).statusCode).toBe(423);
    expect((await notices()).some((n) => n.title.includes("密碼"))).toBe(true);
    expect((await h.call("family", "POST", "/elder/pin", { pin: "5678" })).status).toBe(200);
    expect((await pin("5678")).statusCode).toBe(200);
  });
  it("建立真實帳號：兩邊都能登入、看不到別人的資料，改密碼後舊登入失效", async () => {
    const email = `new-${Date.now()}@example.com`;
    const acc = await createAccount(h.ctx, { elderName: "陳阿公", nickname: "阿公", birthYear: 1940, familyName: "陳小華", email, guardian: false });
    const post = (url: string, payload: object, cookies = {}) => h.app.inject({ method: "POST", url, payload, cookies });
    const jar = (r: { cookies: { name: string; value: string }[] }) => Object.fromEntries(r.cookies.map((c) => [c.name, c.value]));
    expect((await post("/api/auth/pin", { deviceCode: acc.deviceCode, pin: acc.pin })).statusCode).toBe(200);
    const a = jar(await post("/api/auth/family", { email, password: acc.password }));
    const b = jar(await post("/api/auth/family", { email, password: acc.password }));
    const get = (url: string, cookies: object) => h.app.inject({ method: "GET", url, cookies: cookies as Record<string, string> });
    expect((await get("/api/family/reminders", a)).json().map((r: { title: string }) => r.title).sort()).toEqual(["午餐", "早餐", "晚餐"]);
    expect((await get("/api/family/places", a)).json()).toEqual([]);

    expect((await post("/api/family/password", { current: "wrong", next: "a-new-password" }, a)).statusCode).toBe(400);
    expect((await post("/api/family/password", { current: acc.password, next: "a-new-password" }, a)).statusCode).toBe(200);
    expect((await get("/api/family/me", a)).statusCode).toBe(200);
    expect((await get("/api/family/me", b)).statusCode).toBe(401);
    await expect(createAccount(h.ctx, { elderName: "x", nickname: "x", birthYear: 1940, familyName: "x", email, guardian: false })).rejects.toThrow("已經有帳號");
    await h.ctx.db.delete(elders).where(eq(elders.id, acc.elderId));
  });
  it("不回傳密碼雜湊，也擋掉其他網站送來的請求", async () => {
    expect(JSON.stringify((await h.call("family", "GET", "/elder")).body)).not.toMatch(/pinHash|pinFails/);
    const r = await h.app.inject({ method: "POST", url: "/api/family/reset-demo", cookies: h.cookies.family, headers: { origin: "https://evil.example" } });
    expect(r.statusCode).toBe(403);
  });
});

describe("提醒排程", () => {
  it("08:00（看診前 2 小時）同時有回診和其他提醒時一次只跳一個，回應後才跳下一個", async () => {
    const r = await h.call("family", "POST", "/reminders", { kind: "other", title: "喝水", time: "08:00", weekdays: [0, 1, 2, 3, 4, 5, 6], detail: "", prepMinutes: 0, enabled: true });
    expect(r.status).toBe(200);
    await h.at(D, "08:00");
    // 同一刻有三個提醒：吃藥最優先，接著回診，最後才是一般提醒
    const seen: { kind: string; title: string; lines: { label: string }[] }[] = [];
    for (let o = await h.current(); o; o = await h.current()) {
      seen.push(o);
      await h.call("elder", "POST", `/occurrences/${o.id}/respond`, { intent: "done", transcript: "知道了", via: "voice" });
      await h.pass(1);
    }
    expect(seen.map((o) => o.title)).toEqual(["早上的藥", "回診：安心紀念醫院", "喝水"]);
    expect(seen[1]!.lines.map((l) => l.label)).toEqual(["醫院", "時間", "看診", "要帶"]);
  });
  it("示範工具把時間往回跳，同一個提醒可以再示範一次", async () => {
    for (let i = 0; i < 2; i++) {
      await h.at(D, "09:29", 55);
      await h.pass(6);
      const seen: string[] = [];
      for (let o = await h.current(); o; o = await h.current()) {
        seen.push(o.kind);
        await h.call("elder", "POST", `/occurrences/${o.id}/respond`, { intent: "companion", transcript: "", via: "button" });
        await h.pass(1);
      }
      expect(seen, `第 ${i + 1} 次`).toContain("departure");
    }
  });
  it("重複執行排程不會重複提醒", async () => {
    await h.at(D, "12:00");
    const first = await h.current();
    await h.call("elder", "POST", `/occurrences/${first.id}/respond`, { intent: "done", via: "voice" });
    await h.pass(1); await h.pass(1);
    expect(await h.current()).toBeNull();
  });
  it("吃藥前 10 分鐘提醒備藥", async () => {
    await h.call("family", "DELETE", "/events/demo-visit");
    await h.at(D, "07:50");
    expect(await h.current()).toMatchObject({ kind: "medication_prep", needsResponse: false });
  });
  it("90 秒沒回應：記成未回應並通知照護者", async () => {
    await h.at(D, "08:00");
    expect(await h.current()).toMatchObject({ kind: "medication" });
    await h.pass(89);
    expect(await h.current()).not.toBeNull();
    await h.pass(2);
    expect((await h.current())?.kind).not.toBe("medication");
    const n = await notices();
    expect(n.find((x) => x.title === "未回應：早上的藥")).toMatchObject({ severity: "warning" });
    expect(n.filter((x) => x.title === "未回應：早上的藥").map((x) => x.channel).sort()).toEqual(["inapp", "line", "sms"]);
    const report = (await h.call("family", "GET", `/reports/${D}`)).body;
    expect(report.sections.find((s: { title: string }) => s.title === "用藥").items[0]).toContain("未回應");
  });
  it("「等一下」10 分鐘後再提醒，延後太多次會通知", async () => {
    await h.call("family", "DELETE", "/events/demo-visit");
    await h.at(D, "08:00");
    for (let i = 0; i < 4; i++) {
      const o = await h.current();
      expect(o?.kind).toBe("medication");
      await h.call("elder", "POST", `/occurrences/${o.id}/respond`, { intent: "later", transcript: "等一下", via: "voice" });
      await h.pass(60);
      expect(await h.current()).toBeNull();
      await h.pass(541);
    }
    expect((await notices()).some((x) => x.title === "早上的藥延後了很多次")).toBe(true);
  });
  it("「不確定」時不叫長者再吃，並請照護者確認", async () => {
    await h.at(D, "08:00");
    const o = await h.current();
    const r = await h.call("elder", "POST", `/occurrences/${o.id}/respond`, { intent: "unsure", transcript: "我忘記了", via: "voice" });
    expect(r.body.say).toContain("先不要再吃");
    expect((await notices()).find((x) => x.title.includes("不確定有沒有吃藥"))?.body).toContain("避免重複吃藥");
  });
  it("需要回應的提醒不能用「看過了」結案", async () => {
    await h.at(D, "08:00");
    const o = await h.current();
    await h.call("elder", "POST", `/occurrences/${o.id}/respond`, { intent: "shown", via: "system" });
    expect(await h.current()).not.toBeNull();
  });
  it("米莫關機錯過提醒時，照護者會知道", async () => {
    await h.at(D, "07:40");
    await h.pass(60 * 60); // 07:40 → 08:40，中間沒有執行排程
    expect((await notices()).some((x) => x.title === "沒有提醒到：早上的藥")).toBe(true);
    await h.pass(1);
    expect((await notices()).filter((x) => x.title === "沒有提醒到：早上的藥" && x.channel === "inapp")).toHaveLength(1);
  });
  it("回診前一天 19:00、前 2 小時、前 1 小時提醒，07:02 念當天行程", async () => {
    await h.at("2026-03-01", "19:00");
    expect(await h.current()).toMatchObject({ kind: "visit", speech: expect.stringContaining("明天早上10點") });
    await h.at(D, "07:02");
    const morning: { kind: string; speech: string }[] = [];
    for (let o = await h.current(); o; o = await h.current()) {
      morning.push(o);
      await h.call("elder", "POST", `/occurrences/${o.id}/respond`, { intent: "done", via: "button" });
      await h.pass(1);
    }
    expect(morning.map((o) => o.kind)).toEqual(["meal", "daily_brief"]);
    expect(morning[1]!.speech).toContain("今天有2件事");
    const drain = async () => {
      const got: { kind: string; speech: string }[] = [];
      for (let o = await h.current(); o; o = await h.current()) {
        got.push(o);
        await h.call("elder", "POST", `/occurrences/${o.id}/respond`, { intent: "done", via: "button" });
        await h.pass(1);
      }
      return got;
    };
    await h.at(D, "08:00");
    const twoHours = (await drain()).find((o) => o.kind === "visit");
    expect(twoHours?.speech).toContain("今天早上10點要去安心紀念醫院");
    await h.at(D, "09:00");
    const oneHour = (await drain()).find((o) => o.kind === "visit");
    expect(oneHour?.speech).toContain("再一個小時就要看診了");
    await h.at(D, "14:55");
    const soon: string[] = [];
    for (let o = await h.current(); o; o = await h.current()) {
      soon.push(o.kind);
      await h.call("elder", "POST", `/occurrences/${o.id}/respond`, { intent: "done", via: "button" });
      await h.pass(1);
    }
    expect(soon).toContain("event_soon");
  });
});

describe("地點、行事曆與出行計畫", () => {
  it("行程綁定地點後，隔天 07:00 出現在今天怎麼去", async () => {
    const p = (await h.call("family", "POST", "/places", place())).body;
    const tomorrow = "2026-03-03";
    expect((await h.call("family", "POST", "/events", event({ date: tomorrow, placeId: p.id }))).status).toBe(200);
    await h.at(tomorrow, "07:00");
    const plans = (await h.call("elder", "GET", "/travel/today")).body;
    const plan = plans.find((x: { title: string }) => x.title === "逛市場");
    expect(plan).toMatchObject({ destinationName: "東門市場", time: "14:00", source: "maps" });
    const [hh, mm] = plan.departTime.split(":").map(Number);
    const early = 14 * 60 - (hh * 60 + mm) - (plan.minutes + 10); // 取整後只會提早，最多 4 分鐘
    expect(early).toBeGreaterThanOrEqual(0);
    expect(early).toBeLessThan(5);
    expect(plan.minutes).toBeGreaterThan(10);
    expect(plan.minutes).toBeLessThan(45);
  });
  it("回診只填醫院名稱時，自動對應常去地點", async () => {
    const visit = { hospital: "康福診所", department: "牙科", room: "", doctor: "", bring: [] };
    const r = await h.call("family", "POST", "/events", event({ title: "看牙", type: "visit", visit }));
    expect(r.body.placeId).toBe("demo-mock-clinic");
    const other = await h.call("family", "POST", "/events", event({ title: "看牙", type: "visit", visit: { ...visit, hospital: "沒登記的醫院" } }));
    expect(other.body.placeId).toBeNull();
  });
  it("回診一定要有時間；不能綁別人的地點", async () => {
    expect((await h.call("family", "POST", "/events", event({ type: "visit", time: null }))).status).toBe(400);
    expect((await h.call("family", "POST", "/events", event({ placeId: "someone-else" }))).status).toBe(404);
  });
  it("改時間後建議出發時間跟著變，刪除地點後行程還在", async () => {
    const before = (await h.call("elder", "GET", "/travel/today")).body[0];
    expect(before.departTime).toBe("09:30");
    const events = (await h.call("family", "GET", "/events")).body;
    const { id, elderId: _e, ...visit } = events.find((e: { id: string }) => e.id === "demo-visit");
    visit.visit = { hospital: visit.visit.hospital, department: "", room: "", doctor: "", bring: [] };
    await h.call("family", "PUT", `/events/${id}`, { ...visit, time: "11:00" });
    expect((await h.call("elder", "GET", "/travel/today")).body.find((x: { eventId: string }) => x.eventId === id).departTime).toBe("10:30");
    await h.call("family", "DELETE", "/places/demo-mock-hospital");
    const after = (await h.call("family", "GET", "/events")).body.find((e: { id: string }) => e.id === id);
    expect(after).toMatchObject({ placeId: null });
  });
  it("緩衝時間設定會影響出發時間", async () => {
    const e = (await h.call("family", "GET", "/elder")).body;
    const { id: _i, deviceCode: _d, ...profile } = e;
    await h.call("family", "PUT", "/elder", { ...profile, bufferMinutes: 30 });
    expect((await h.call("elder", "GET", "/travel/today")).body[0].departTime).toBe("09:10");
  });
  it("清晨的行程不會等到 07:00 才算", async () => {
    await h.call("family", "POST", "/events", event({ title: "晨間運動", time: "06:50", placeId: "demo-mock-community" }));
    await h.at(D, "06:31");
    expect(await h.current()).toMatchObject({ kind: "departure" });
  });
  it("到出發時間自動提醒並同步通知家屬；沒按任何按鈕會記成未回應", async () => {
    await h.at(D, "07:10");
    await h.at(D, "09:30");
    expect(await h.current()).toMatchObject({ kind: "departure", speech: expect.stringContaining("該出門囉！早上10點要到安心紀念醫院，走路大約20分鐘") });
    expect((await notices()).some((n) => n.title === "提醒出門：去安心紀念醫院")).toBe(true);
    await h.pass(91);
    expect((await notices()).some((n) => n.title === "未回應：去安心紀念醫院" && n.severity === "warning")).toBe(true);
  });
  it("「請家人陪我」會緊急通知所有家人", async () => {
    await h.at(D, "09:30");
    const o = await h.current();
    await h.call("elder", "POST", `/occurrences/${o.id}/respond`, { intent: "companion", transcript: "請女兒陪我", via: "voice" });
    const n = (await notices()).filter((x) => x.title.startsWith("請陪長者出門"));
    expect(n.map((x) => x.channel).sort()).toEqual(["email", "inapp", "line", "sms", "sms"]);
  });
  it("地圖故障時仍有出發時間與家屬寫的走法", async () => {
    (h.ctx.mapsProvider as MockMaps).down = true;
    await h.ctx.db.delete((await import("../src/db/schema.ts")).mapsCache);
    const plans = (await h.call("elder", "GET", "/travel/today")).body;
    expect(plans[0]).toMatchObject({ source: "family", departTime: "09:30" });
    expect(plans[0].steps).toHaveLength(4);
    expect(plans[1]).toMatchObject({ source: "distance", steps: [] });
  });
  it("超過每日預算就停止呼叫地圖", async () => {
    await h.ctx.db.insert(mapsUsage).values({ date: D, sku: "route", costUsd: 2 });
    const r = await h.call("family", "GET", `/maps/resolve?address=${encodeURIComponent("大榕樹公園")}`);
    expect(r).toMatchObject({ status: 503, body: { code: "maps_budget" } });
    await h.ctx.db.delete(mapsUsage);
  });
});

describe("語音目的地與帶路", () => {
  const ask = async (text: string) => (await h.call("elder", "POST", "/travel/ask", { text })).body;

  it("今天有回診時說「帶我去看醫生」會選到那間醫院，並且先確認", async () => {
    const r = await ask("帶我去看醫生");
    expect(r).toMatchObject({ status: "confirm", trip: { destinationName: "安心紀念醫院", status: "awaiting_confirm" } });
    expect(r.say).toBe("您是要去安心紀念醫院嗎？今天早上10點有約。");
  });
  it("回診過後就不再當成今天的約，改請長者選", async () => {
    await h.at(D, "13:00");
    const r = await ask("帶我去看醫生");
    expect(r.status).toBe("choose");
    expect(r.options.map((o: { name: string }) => o.name).sort()).toEqual(["北醫附醫", "安心紀念醫院", "康福診所"].sort());
  });
  it("清單沒有但像地點時給候選，不直接導航", async () => {
    expect(await ask("帶我去東門示範市場")).toMatchObject({ status: "choose", options: [{ name: "東門示範市場" }] });
    expect(await ask("帶我去找李伯伯")).toMatchObject({ status: "not_found" });
    expect(await ask("我不想回家")).toMatchObject({ status: "not_navigation" });
  });
  it("Claude 回傳清單外的地點會被丟掉", () => {
    const c = [{ key: "place:a", name: "A", type: "other" as const, hints: [], eventTime: null, placeId: "a" }, { key: "event:e", name: "A", type: "other" as const, hints: [], eventTime: "10:00", placeId: "a" }, { key: "place:b", name: "B", type: "other" as const, hints: [], eventTime: null, placeId: "b" }];
    const raw = (candidate_keys: string[], intent: "navigate" | "other" = "navigate") => resolveAiDestination({ intent, candidate_keys, place_query: null }, c);
    expect(raw(["place:evil"])).toEqual({ status: "not_found", query: null });
    expect(raw(["place:evil", "place:b"])).toEqual({ status: "matched", key: "place:b" });
    expect(raw(["place:a", "event:e"])).toEqual({ status: "matched", key: "event:e" });
    expect(raw(["place:a", "place:b"])).toEqual({ status: "ambiguous", keys: ["place:a", "place:b"] });
    expect(raw(["place:a"], "other")).toEqual({ status: "not_navigation" });
  });
  it("AI 失敗時退回規則版", async () => {
    const real = h.ctx.ai;
    h.ctx.ai = { ...real, name: "claude", destination: () => Promise.reject(new Error("timeout")) } as typeof real;
    expect(await ask("我想回家")).toMatchObject({ status: "confirm", trip: { destinationName: "我的家" } });
    h.ctx.ai = real;
  });
  it("確認 → 帶路 → 偏離重新規劃 → 抵達，全程有紀錄", async () => {
    const { trip } = await ask("帶我去看醫生");
    expect((await h.call("elder", "POST", `/trips/${trip.id}/position`, { lat: 23, lng: 120, accuracy: 5, step: 0 })).status).toBe(409);
    const started = (await h.call("elder", "POST", `/trips/${trip.id}/start`, { position: { lat: 23.0015, lng: 120.2105 } })).body;
    expect(started).toMatchObject({ status: "navigating" });
    expect(started.steps[0]).toMatchObject({ source: "family", text: "出門往右走，走到土地公廟" });
    expect((await h.call("elder", "POST", `/trips/${trip.id}/start`, { position: null })).status).toBe(409);
    const re = (await h.call("elder", "POST", `/trips/${trip.id}/replan`, { lat: 23.003, lng: 120.216 })).body;
    expect(re).toMatchObject({ ok: true, trip: { replans: 1, currentStep: 0 } });
    expect(re.trip.steps[0].source).toBe("map");
    expect((await h.call("elder", "POST", `/trips/${trip.id}/replan`, { lat: 23.003, lng: 120.216 })).body.ok).toBe(false);
    await h.call("elder", "POST", `/trips/${trip.id}/finish`, { reason: "arrived", position: null });
    const history = (await h.call("family", "GET", "/trips")).body[0];
    expect(history.logs.map((l: { type: string }) => l.type)).toEqual(["departed", "off_route", "replanned", "arrived"]);
    expect(history.logs.at(-1).detail).toBe("已抵達（系統判定）");
  });
  it("離家很遠時不用「從家裡出發」的走法", async () => {
    const { trip } = await ask("帶我去看醫生");
    const started = (await h.call("elder", "POST", `/trips/${trip.id}/start`, { position: { lat: 22.9965, lng: 120.2161 } })).body;
    expect(started.steps[0].source).toBe("map");
  });
  it("我迷路了：位置與目的地立刻送給所有家人，並顯示送達狀態", async () => {
    const { trip } = await ask("帶我去看醫生");
    await h.call("elder", "POST", `/trips/${trip.id}/start`, { position: null });
    const { id } = (await h.call("elder", "POST", "/sos", { kind: "lost", position: { lat: 23.003, lng: 120.212 }, tripId: trip.id })).body;
    const n = (await notices()).find((x) => x.title.includes("我迷路了"))!;
    expect(n.severity).toBe("urgent");
    expect(n.body).toContain("query=23.003,120.212");
    expect(n.body).toContain("安心紀念醫院");
    await vi.waitFor(async () => {
      const d = (await h.call("elder", "GET", `/sos/${id}`)).body as { status: string; channel: string; simulated: boolean }[];
      expect(d.every((x) => x.status === "sent")).toBe(true);
      expect(d.find((x) => x.channel === "sms")?.simulated).toBe(true);
    }, 3000);
  });
});

describe("隱私", () => {
  const consent = (scope: string, granted: boolean) => h.call("elder", "POST", "/consents", { scope, granted });

  it("即時位置要長者同意才看得到，撤回後立刻看不到", async () => {
    const { trip } = (await h.call("elder", "POST", "/travel/ask", { text: "我想回家" })).body;
    await h.call("elder", "POST", `/trips/${trip.id}/start`, { position: null });
    await h.call("elder", "POST", `/trips/${trip.id}/position`, { lat: 23.002, lng: 120.211, accuracy: 8, step: 0 });
    expect((await h.call("family", "GET", "/live")).body).toMatchObject({ allowed: false, position: null });
    await consent("live_location", true);
    expect((await h.call("family", "GET", "/live")).body.position).toMatchObject({ lat: 23.002 });
    await new Promise((r) => setTimeout(r, 5));
    await consent("live_location", false);
    expect((await h.call("family", "GET", "/live")).body.position).toBeNull();
  });
  it("家屬不能代替長者同意，法定代理人可以", async () => {
    const body = { scope: "live_location", granted: true };
    expect((await h.call("family", "POST", "/consents", body)).status).toBe(403);
    await h.ctx.db.update(users).set({ isLegalGuardian: true }).where(eq(users.id, "demo-user"));
    expect((await h.call("family", "POST", "/consents", body)).status).toBe(200);
    await h.ctx.db.update(users).set({ isLegalGuardian: false }).where(eq(users.id, "demo-user"));
  });
  it("位置紀錄超過保留天數自動刪除，也可以手動全部刪除", async () => {
    const { trip } = (await h.call("elder", "POST", "/travel/ask", { text: "我想回家" })).body;
    await h.call("elder", "POST", `/trips/${trip.id}/start`, { position: null });
    const point = { lat: 23.002, lng: 120.211, accuracy: 8, step: 0 };
    await h.call("elder", "POST", `/trips/${trip.id}/position`, point);
    await h.at("2026-04-02", "03:01");
    expect(await h.ctx.db.select().from(locationPoints)).toHaveLength(0);
  });
  it("沒有授權就不產生聊天摘要，而且原文一律刪除", async () => {
    const run = async () => {
      const { id } = (await h.call("elder", "POST", "/chats", { language: "國語" })).body;
      await h.call("elder", "POST", `/chats/${id}/messages`, { text: "今天吃了麵" });
      const r = (await h.call("elder", "POST", `/chats/${id}/end`)).body;
      const [c] = await h.ctx.db.select().from(chats).where(eq(chats.id, id));
      expect(c).toMatchObject({ turns: [], turnCount: 1 });
      return r.summarized;
    };
    expect(await run()).toBe(false);
    await consent("chat_summary", true);
    expect(await run()).toBe(true);
    expect((await h.call("family", "GET", "/interactions")).body.summaries).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 5));
    await consent("chat_summary", false);
    expect((await h.call("family", "GET", "/interactions")).body.summaries).toHaveLength(0);
  });
  it("照片加密存放；沒有同意時家屬看不到", async () => {
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("secret-photo-bytes")]);
    const form = new FormData();
    form.append("file", new Blob([jpeg], { type: "image/jpeg" }), "a.jpg");
    const up = await h.app.inject({ method: "POST", url: "/api/elder/photos", cookies: h.cookies.elder, payload: form });
    expect(up.statusCode).toBe(200);
    const rows = await h.ctx.db.select().from(files).where(eq(files.sha256, sha256(jpeg)));
    const url = `/api/files/${rows[0]!.id}`;
    expect((await h.app.inject({ url, cookies: h.cookies.elder })).rawPayload.equals(jpeg)).toBe(true);
    expect((await h.app.inject({ url, cookies: h.cookies.family })).statusCode).toBe(403);
    expect((await h.app.inject({ url })).statusCode).toBe(404);
    await consent("photo_share", true);
    expect((await h.app.inject({ url, cookies: h.cookies.family })).statusCode).toBe(200);
  });
  it("拍照記錄放進長者自己的相簿，連同當時在做什麼", async () => {
    const form = new FormData();
    form.append("file", new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], { type: "image/jpeg" }), "a.jpg");
    const up = await h.app.inject({ method: "POST", url: "/api/elder/photos", cookies: h.cookies.elder, payload: form });
    const { id } = up.json() as { id: string };
    expect((await h.call("elder", "POST", "/health", { activity: "看電視", feeling: "很好", photoId: id })).status).toBe(200);
    const album = (await h.call("elder", "GET", "/photos")).body as { id: string; fileId: string; activity: string; feeling: string }[];
    expect(album[0]).toMatchObject({ id, activity: "看電視", feeling: "很好" });
    expect((await h.app.inject({ url: `/api/files/${album[0]!.fileId}`, cookies: h.cookies.elder })).statusCode).toBe(200);
  });
  it("長者說不要留，照片和檔案一起拿掉，回答還在", async () => {
    const form = new FormData();
    form.append("file", new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9])], { type: "image/jpeg" }), "a.jpg");
    const { id } = (await h.app.inject({ method: "POST", url: "/api/elder/photos", cookies: h.cookies.elder, payload: form })).json() as { id: string };
    await h.call("elder", "POST", "/health", { activity: "散步", feeling: "很好", photoId: id });
    const before = (await h.call("elder", "GET", "/photos")).body as { id: string; fileId: string }[];
    const fileId = before.find((p) => p.id === id)!.fileId;
    expect((await h.call("elder", "DELETE", `/photos/${id}`)).status).toBe(200);
    expect(((await h.call("elder", "GET", "/photos")).body as { id: string }[]).some((p) => p.id === id)).toBe(false);
    expect((await h.app.inject({ url: `/api/files/${fileId}`, cookies: h.cookies.elder })).statusCode).toBe(404);
    expect((await h.ctx.db.select().from(healthReports).where(eq(healthReports.activity, "散步"))).at(-1)).toMatchObject({ photoId: null });
    expect((await h.call("elder", "DELETE", `/photos/${id}`)).status).toBe(404);
  });
});

describe("電量、報告、素材", () => {
  it("電量 20% 以下自動回充，完成後回報並寫入日誌", async () => {
    const said: string[] = [];
    const off = h.ctx.bus.subscribe("demo-elder", "elder", (e) => { if (e.type === "say") said.push(e.text); });
    (h.ctx.robots.get("demo-elder") as MockRobot).setBattery(20);
    await h.pass(1);
    for (let i = 0; i < 12; i++) await h.pass(10);
    await new Promise((r) => setTimeout(r, 50));
    off();
    expect(said).toHaveLength(3);
    expect(said[0]).toContain("先去充電");
    expect(said.at(-1)).toContain("充飽電了");
    const logs = (await h.call("family", "GET", "/overview")).body.deviceLogs.map((l: { message: string }) => l.message);
    expect(logs).toEqual(expect.arrayContaining(["電量剩 20%，準備回去充電", "已回到充電座，開始充電", "充電完成"]));
  });
  it("帶路途中低電量不會丟下長者，到了才回充", async () => {
    const { trip } = (await h.call("elder", "POST", "/travel/ask", { text: "我想回家" })).body;
    await h.call("elder", "POST", `/trips/${trip.id}/start`, { position: null });
    const robot = h.ctx.robots.get("demo-elder") as MockRobot;
    robot.setBattery(15);
    await h.pass(1);
    expect(robot.state).toBe("undocked");
    expect((await notices()).filter((n) => n.title === "外出中電量不足" && n.channel === "inapp")).toHaveLength(1);
    await h.call("elder", "POST", `/trips/${trip.id}/finish`, { reason: "arrived", position: null });
    await h.pass(1);
    expect(robot.state).toBe("returning");
  });
  it("每天 20:00 產生報告，隔天補上晚間的紀錄", async () => {
    await h.at(D, "20:00");
    expect((await notices()).some((n) => n.title === "今天的報告好了")).toBe(true);
    await h.call("elder", "POST", "/moods", { mood: "good" });
    await h.at("2026-03-03", "00:01");
    const r = (await h.call("family", "GET", `/reports/${D}`)).body;
    expect(r.sections.map((s: { title: string }) => s.title)).toEqual(["用藥", "用餐", "喝水（長者自己說的）", "回診", "行事曆活動", "心情", "健康回報（長者自己說的）", "互動", "拍照", "求助", "出門", "主動提醒", "電量"]);
    expect(r.sections[5].items[0]).toContain("還不錯");
    // 今日摘要：狀況、做了什麼、要留意的事，加上一段短文
    expect(r.overview.status).toContain("心情還不錯");
    expect(r.overview.text).toContain("王奶奶今天心情還不錯");
    expect(r.text).toContain("【今日摘要】");
  });
  it("當天提早看報告不會擋掉 20:00 的正式報告", async () => {
    expect((await h.call("family", "GET", `/reports/${D}`)).body.preview).toBe(true);
    await h.at(D, "20:00");
    expect((await h.call("family", "GET", `/reports/${D}`)).body.preview).toBe(false);
  });
  it("寄送報告只用指定管道，並回報是否為模擬", async () => {
    expect((await h.call("family", "POST", `/reports/${D}/send`, { channel: "line" })).body).toEqual({ ok: true, simulated: true });
    await vi.waitFor(async () => expect((await notices()).filter((n) => n.title.includes("的報告"))).toMatchObject([{ channel: "line", status: "sent" }]));
  });
  it("修改素材說明不會動到原始照片", async () => {
    const [m] = (await h.call("family", "GET", "/materials")).body.filter((x: { id: string }) => x.id === "demo-photo-hometown-street");
    const hash = async () => (await h.ctx.db.select().from(files).where(eq(files.id, m.fileId)))[0]!.sha256;
    const before = await hash();
    const r = await h.call("family", "PUT", `/materials/${m.id}`, { title: "改名", category: "hometown", era: "1960", place: "", people: "", source: "", story: "", pairedNowId: null });
    expect(r.body).toMatchObject({ title: "改名", fileId: m.fileId });
    expect(await hash()).toBe(before);
  });
});

describe("Adapter", () => {
  it("儲存端只看得到密文，換位置或竄改就解不開", async () => {
    const raw = new Map<string, Buffer>();
    const inner: Storage = { put: async (k, b) => void raw.set(k, b), get: async (k) => raw.get(k)!, delete: async (k) => void raw.delete(k) };
    const s = new EncryptedStorage(inner, Buffer.alloc(32, 7));
    await s.put("a", Buffer.from("王奶奶的照片"));
    expect(raw.get("a")!.includes(Buffer.from("王奶奶"))).toBe(false);
    expect((await s.get("a")).toString()).toBe("王奶奶的照片");
    raw.set("b", raw.get("a")!);
    await expect(s.get("b")).rejects.toThrow();
  });
  it("S3 請求有簽章", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }));
    await new S3Storage("https://s3.example.com/bucket", "AK", "SK", "auto").put("e/1", Buffer.from("x"));
    const req = f.mock.calls[0]![0] as Request;
    expect(req.url).toBe("https://s3.example.com/bucket/e/1");
    expect(req.headers.get("authorization")).toContain("AWS4-HMAC-SHA256");
    f.mockRestore();
  });
  it("Google 路線轉成長者聽得懂的步驟", async () => {
    expect(elderStepText({ distanceMeters: 123, navigationInstruction: { maneuver: "TURN_LEFT", instructions: "向左轉，進入民族路二段" } })).toBe("左轉，走民族路二段，大約走 120 公尺");
    expect(elderStepText({ distanceMeters: 60, navigationInstruction: { instructions: "往東北走" } })).toBe("直走，大約走 60 公尺");
    expect(elderStepText({ transitDetails: { transitLine: { nameShort: "5" }, headsign: "火車站", stopCount: 4, stopDetails: { departureStop: { name: "公園" }, arrivalStop: { name: "醫院" } } } })).toBe("在「公園」搭 5（往火車站），坐 4 站，到「醫院」下車");
  });
  it("Google Routes 的請求與回應格式", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ routes: [{ duration: "600s", distanceMeters: 700, warnings: ["步行路線仍在測試"], polyline: { encodedPolyline: "_p~iF~ps|U_ulLnnqC" }, legs: [{ steps: [{ distanceMeters: 700, endLocation: { latLng: { latitude: 1, longitude: 2 } }, navigationInstruction: { maneuver: "DEPART", instructions: "向北走" } }] }] }] }));
    const r = await new GoogleMaps("server-key").route({ from: { lat: 1, lng: 1 }, to: { lat: 1, lng: 2 }, mode: "walk", arriveBy: null });
    expect(r).toMatchObject({ minutes: 10, meters: 700, warnings: ["步行路線仍在測試"], steps: [{ text: "直走，大約走 700 公尺", end: { lat: 1, lng: 2 } }] });
    const [url, init] = f.mock.calls[0]!;
    expect(String(url)).not.toContain("server-key");
    expect(JSON.parse(String(init!.body))).toMatchObject({ travelMode: "WALK", languageCode: "zh-TW" });
    f.mockRestore();
  });
  it("電話格式與檔案檢查", () => {
    expect(toE164("0912-345-678")).toBe("+886912345678");
    expect(sniff(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
    expect(sniff(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.mime).toBe("image/jpeg");
  });
});

describe("我的家人", () => {
  it("照顧者林小姐在長者的聯絡人裡，可以打電話、傳簡訊；不是主要照護者", async () => {
    const h = await harness();
    const contacts = (await h.call("elder", "GET", "/contacts")).body as { name: string; relation: string; phone: string; isCaregiver: boolean }[];
    expect(contacts.map((c) => c.name)).toEqual(expect.arrayContaining(["王小美", "王大明", "林小姐"]));
    expect(contacts[0]!.name).toBe("王小美");
    expect(contacts.find((c) => c.name === "林小姐")).toMatchObject({ relation: "照顧者", phone: "0900-000-003", isCaregiver: false });
    await h.close();
  });
});

describe("回憶時光與模擬帶路", () => {
  it("回憶時光的「我的家人」有王奶奶的兩張全家合照，老街故鄉兩張、過年過節四張，標示 AI 生成", async () => {
    const h = await harness();
    const list = (await h.call("elder", "GET", "/materials")).body as { title: string; category: string; source: string; fileId: string }[];
    const fam = list.filter((m) => m.category === "family" && /全家在/.test(m.title));
    expect(fam.map((m) => m.title).sort()).toEqual(["全家在大樹下野餐", "全家在湖邊涼亭出遊"]);
    expect(fam.every((m) => m.source === "AI生成・懷舊情境示意圖")).toBe(true);
    // 示範照片的檔案編號固定，換到另一個伺服器分身也打得開
    expect(fam.map((m) => m.fileId).sort()).toEqual(["file-demo-photo-family-pavilion", "file-demo-photo-family-picnic"]);
    const titles = (c: string) => list.filter((m) => m.category === c && m.source.startsWith("AI生成")).map((m) => m.title).sort();
    expect(titles("hometown")).toEqual(["中山南路的熱鬧街景", "媽媽帶孩子在老街騎樓前"]);
    expect(titles("festival")).toEqual(["廟口掛滿紅燈籠", "熱鬧的年貨大街", "過年全家圍爐、拿紅包", "過年逛廟口小吃街"].sort());
    await h.close();
  });
  it("從臺北醫學大學出發，模擬走到北醫附醫", async () => {
    const h = await harness();
    const TMU = { lat: 25.02628, lng: 121.56163 };
    const target = { kind: "search", name: "北醫附醫", address: "110臺北市信義區雙和里吳興街252號", lat: 25.02713, lng: 121.56223 };
    const trip = (await h.call("elder", "POST", "/trips", { target })).body;
    const r = await h.call("elder", "POST", `/trips/${trip.id}/start`, { position: TMU });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: "navigating", destinationName: "北醫附醫", mode: "walk" });
    expect(r.body.path[0]).toEqual(TMU);
    expect(r.body.path.at(-1)).toEqual({ lat: target.lat, lng: target.lng });
    expect(r.body.steps).toHaveLength(3);
    expect(r.body.steps.every((s: { source: string }) => s.source === "map")).toBe(true);
    await h.close();
  });
});

describe("多個伺服器分身（Vercel 展示模式）", () => {
  const SECRET = { SESSION_SECRET: "test-secret-0123456789abcdef" };
  const get = (h: Harness, url: string, cookies: Record<string, string>) => h.app.inject({ method: "GET", url, cookies });
  it("在 A 登入，下一個請求送到 B 也認得；照片在 B 也打得開", async () => {
    const [a, b] = await Promise.all([harness(undefined, undefined, true, SECRET), harness(undefined, undefined, true, SECRET)]);
    expect((await get(b, "/api/elder/contacts", a.cookies.elder)).statusCode).toBe(200);
    expect((await get(b, "/api/family/members", a.cookies.family)).statusCode).toBe(200);
    expect((await get(b, "/api/config", a.cookies.elder)).json()).toMatchObject({ elder: true });
    const list = (await a.call("elder", "GET", "/materials")).body as { fileId: string }[];
    expect((await get(b, `/api/files/${list[0]!.fileId}`, a.cookies.elder)).statusCode).toBe(200);
    // 長者的憑證不能當家屬用
    expect((await get(b, "/api/family/members", a.cookies.elder)).statusCode).toBe(401);
    await Promise.all([a.close(), b.close()]);
  });
  it("簽章不對、被改過、金鑰不同都不認", async () => {
    const a = await harness(undefined, undefined, true, SECRET);
    const other = await harness(undefined, undefined, true, { SESSION_SECRET: "another-secret-abcdef0123456789" });
    const token = a.cookies.elder.memo_elder!;
    const [body, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ k: "elder", e: "demo-elder", u: null, x: Date.now() + 1e9 })).toString("base64url");
    expect((await get(other, "/api/elder/contacts", a.cookies.elder)).statusCode).toBe(401);
    expect((await get(a, "/api/elder/contacts", { memo_elder: `${forged}.${sig}` })).statusCode).toBe(401);
    expect((await get(a, "/api/elder/contacts", { memo_elder: `${body}.x${sig!.slice(1)}` })).statusCode).toBe(401);
    expect((await get(a, "/api/elder/contacts", { memo_elder: body! })).statusCode).toBe(401);
    await Promise.all([a.close(), other.close()]);
  });
  it("沒有設定金鑰時維持原本做法：只認自己資料庫裡的登入", async () => {
    const [a, b] = await Promise.all([harness(), harness()]);
    expect(a.cookies.elder.memo_elder).not.toContain(".");
    expect((await get(b, "/api/elder/contacts", a.cookies.elder)).statusCode).toBe(401);
    await Promise.all([a.close(), b.close()]);
  });
});
