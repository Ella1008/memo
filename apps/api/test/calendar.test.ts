import { activityLink, activityPath, addDays, dayMark, twWeekday, WEEKDAYS, WATER_TIMES } from "@memo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { classify, DEMO_ACTIVITIES, DEMO_DECEMBER, DEMO_QUARTER, demoActivityDetails } from "../src/db/demo-calendar.ts";
import { calendarEvents, reminders, visitInfos } from "../src/db/schema.ts";
import { harness, seedForTest, type Harness } from "./helpers.ts";

/** 王奶奶 2027 年 1–3 月的展示行事曆。這裡只用展示資料，不加測試用的當天行程 */
let h: Harness;
beforeAll(async () => { h = await harness("2027-01-01", "06:30", false); });
afterAll(() => h.close());
beforeEach(async () => {
  await seedForTest(h.ctx, null);
  await h.at("2027-01-01", "06:30");
});

type Activity = { id: string; title: string; date: string; time: string; category: string; place: string | null; mapUrl: string | null; bring: string[]; note: string; visit: { hospital: string; department: string; bring: string[] } | null; record: { status: string; completedAt: string | null; participation: string | null; mood: string | null; checked: string[]; note: string; updatedBy: string } | null };
const month = async (m: string, who: "elder" | "family" = "elder") => (await h.call(who, "GET", who === "elder" ? `/calendar?month=${m}` : `/activities?month=${m}`)).body as Activity[];
const SPEECH_VISIT = "王奶奶，今天早上要去北醫附醫神經內科看醫生喔！記得帶健保卡、用藥清單和日常照護紀錄本。";
const SPEECH_SING = "王奶奶，今天下午有唱歌班喔！記得帶水壺和歌本。";

describe("展示資料：90 天、182 項活動", () => {
  it("2027/1/1 到 3/31 每天都有 10:00 與 15:00，另有除夕與元宵兩個晚上的活動", () => {
    expect(DEMO_QUARTER).toHaveLength(182);
    expect(new Set(DEMO_QUARTER.map((a) => a.id)).size).toBe(182);
    const dates = [...new Set(DEMO_QUARTER.map((a) => a.date))];
    expect(dates).toHaveLength(90);
    dates.forEach((d, i) => expect(d).toBe(addDays("2027-01-01", i)));
    for (const d of dates) expect(DEMO_QUARTER.filter((a) => a.date === d).map((a) => a.time).slice(0, 2)).toEqual(["10:00", "15:00"]);
    expect(DEMO_QUARTER.filter((a) => !["10:00", "15:00"].includes(a.time)).map((a) => [a.date, a.time, a.title])).toEqual([
      ["2027-02-05", "18:00", "與家人圍爐吃年夜飯"],
      ["2027-02-20", "18:30", "家人陪同欣賞元宵花燈，依體力決定是否外出"],
    ]);
    expect(DEMO_QUARTER.every((a) => /^\d{4}-\d{2}-\d{2}$/.test(a.date) && /^\d{2}:\d{2}$/.test(a.time))).toBe(true);
  });
  it("資料寫的星期和日期算出來的一致", () => {
    for (const a of DEMO_ACTIVITIES) expect(`${a.date} ${a.weekday}`).toBe(`${a.date} ${WEEKDAYS[twWeekday(a.date)]}`);
  });
  it("沒有每天固定的作息：同一個活動最多出現在 12 天（每週三唱歌班）", () => {
    const days = new Map<string, number>();
    for (const a of DEMO_QUARTER) days.set(a.title, (days.get(a.title) ?? 0) + 1);
    expect(Math.max(...days.values())).toBe(12);
    expect([...days].filter(([, n]) => n === 12).map(([t]) => t)).toEqual(["長青唱歌班"]);
  });
  it("每週三下午唱歌班，春節 2/10 停課", () => {
    const wednesdays = [...new Set(DEMO_QUARTER.map((a) => a.date))].filter((d) => twWeekday(d) === 3);
    expect(wednesdays).toHaveLength(13);
    for (const d of wednesdays) {
      const pm = DEMO_QUARTER.find((a) => a.date === d && a.time === "15:00")!;
      if (d === "2027-02-10") expect(pm.title).not.toContain("唱歌班");
      else expect(pm.title).toBe("長青唱歌班");
    }
  });
  it("八種分類都有用到；節日、回診分得對", () => {
    const cats = new Set(DEMO_QUARTER.map((a) => classify(a.title)));
    expect([...cats].sort()).toEqual(["cognitive", "family", "festival", "life", "medical", "nostalgia", "physical", "social"]);
    expect(classify("北醫附醫神經內科回診（失智症定期追蹤）")).toBe("medical");
    expect(classify("貼春聯")).toBe("festival");
    expect(classify("家人陪同欣賞元宵花燈，依體力決定是否外出")).toBe("festival");
    expect(classify("長青唱歌班")).toBe("social");
  });
});

describe("展示資料：2026 年 12 月", () => {
  it("12/1 到 12/31 每天都有 10:00 與 15:00，平安夜 18:30、跨年夜 19:00 另有活動；1–3 月照舊", () => {
    expect(DEMO_DECEMBER).toHaveLength(64);
    const dates = [...new Set(DEMO_DECEMBER.map((a) => a.date))];
    expect(dates).toHaveLength(31);
    dates.forEach((d, i) => expect(d).toBe(addDays("2026-12-01", i)));
    for (const d of dates) expect(DEMO_DECEMBER.filter((a) => a.date === d).map((a) => a.time).slice(0, 2)).toEqual(["10:00", "15:00"]);
    expect(DEMO_DECEMBER.filter((a) => !["10:00", "15:00"].includes(a.time)).map((a) => [a.date, a.time, a.title])).toEqual([
      ["2026-12-24", "18:30", "家庭平安夜聚會"],
      ["2026-12-31", "19:00", "家庭迎新年活動"],
    ]);
    expect(DEMO_ACTIVITIES).toHaveLength(64 + 182);
    expect(new Set(DEMO_ACTIVITIES.map((a) => a.id)).size).toBe(DEMO_ACTIVITIES.length);
    expect([...new Set(DEMO_ACTIVITIES.map((a) => a.date))]).toHaveLength(121);
  });
  it("每週三下午唱歌班（12/23、12/30 是同樂會），提前 30 分鐘、帶水壺歌本、在社區活動中心", () => {
    const wednesdays = [...new Set(DEMO_DECEMBER.map((a) => a.date))].filter((d) => twWeekday(d) === 3);
    expect(wednesdays).toEqual(["2026-12-02", "2026-12-09", "2026-12-16", "2026-12-23", "2026-12-30"]);
    expect(wednesdays.map((d) => DEMO_DECEMBER.find((a) => a.date === d && a.time === "15:00")!.title)).toEqual([
      "長青唱歌班", "長青唱歌班", "長青唱歌班", "長青唱歌班・聖誕歌曲同樂會", "長青唱歌班・年末同樂會",
    ]);
    for (const d of wednesdays) {
      const a = DEMO_DECEMBER.find((x) => x.date === d && x.time === "15:00")!;
      expect(classify(a.title)).toBe("social");
      expect(demoActivityDetails(a)).toMatchObject({
        placeId: "demo-mock-community", bring: ["水壺", "歌本"], remindMinutes: 30,
        speech: "王奶奶，今天下午有唱歌班喔！記得準備水壺和歌本，我們一起和好朋友唱歌吧！",
      });
    }
  });
  it("沒有回診、沒有每天固定的作息", () => {
    expect(DEMO_DECEMBER.some((a) => /回診/.test(a.title))).toBe(false);
    const days = new Map<string, number>();
    for (const a of DEMO_DECEMBER) days.set(a.title, (days.get(a.title) ?? 0) + 1);
    expect(Math.max(...days.values())).toBeLessThanOrEqual(3);
  });
  it("節日的語音、地點與注意事項照規格", () => {
    const at = (date: string, time: string) => demoActivityDetails(DEMO_DECEMBER.find((a) => a.date === date && a.time === time)!);
    expect(at("2026-12-07", "10:00").speech).toBe("王奶奶，今天是大雪節氣，天氣漸漸變冷了，出門記得穿暖一點喔！");
    expect(at("2026-12-22", "10:00")).toMatchObject({ speech: "王奶奶，今天是冬至喔！我們可以和家人一起搓湯圓，聊聊以前過冬至的故事。", placeId: "demo-mock-home" });
    expect(at("2026-12-22", "10:00").note).toContain("吞嚥");
    expect(at("2026-12-24", "18:30").speech).toBe("王奶奶，今天是平安夜，晚上可以和家人一起欣賞漂亮的聖誕燈飾喔！");
    expect(at("2026-12-25", "10:00").speech).toBe("王奶奶，聖誕快樂！今天是放假的日子，可以和家人一起度過溫暖的時光喔！");
    expect(at("2026-12-31", "19:00").speech).toBe("王奶奶，今天是 2026 年的最後一天，明天就是 2027 年囉！我們一起回顧今年美好的回憶吧！");
    expect(at("2026-12-31", "19:00").note).toContain("不強制熬夜");
    for (const t of ["家人陪同採買聖誕裝飾", "與孫子女製作聖誕卡片", "與家人一起搓湯圓", "品嚐湯圓、分享冬至回憶", "家庭平安夜聚會", "與家人交換禮物", "家庭迎新年活動", "製作新年賀卡"]) expect(classify(t), t).toBe("festival");
  });
  it("國定假日與連假標紅；大雪、冬至、平安夜、跨年夜只是節慶，不標成放假", () => {
    const off = (d: string) => dayMark(d)?.off;
    expect(["2026-12-25", "2026-12-26", "2026-12-27", "2027-01-01"].map(off)).toEqual([true, true, true, true]);
    expect(["2026-12-07", "2026-12-22", "2026-12-24", "2026-12-31"].map(off)).toEqual([false, false, false, false]);
    expect(dayMark("2026-12-25")?.name).toBe("聖誕節、行憲紀念日");
    expect(dayMark("2026-12-16")).toBeNull();
  });
});

describe("行事曆 API", () => {
  it("三個月合計 182 項，都有分類；資料庫裡沒有心臟內科回診或血壓紀錄本", async () => {
    const all = [...(await month("2027-01")), ...(await month("2027-02")), ...(await month("2027-03"))];
    expect(all).toHaveLength(182);
    expect(all.every((a) => a.category)).toBe(true);
    const events = await h.ctx.db.select().from(calendarEvents);
    const visits = await h.ctx.db.select().from(visitInfos);
    expect(JSON.stringify([events, visits])).not.toMatch(/心臟內科|血壓紀錄本/);
    expect(await month("2026-12")).toHaveLength(64);
    expect(await month("2026-11")).toEqual([]);
    expect(await month("2027-04")).toEqual([]);
  });
  it("展示資料每天固定的只有喝水，沒有三餐、吃藥；其他今日提醒跟著當天的行事曆", async () => {
    expect((await h.ctx.db.select().from(reminders)).map((r) => `${r.kind} ${r.time}`)).toEqual(WATER_TIMES.map((t) => `water ${t}`));
    const others = (rows: { title: string }[]) => rows.map((r) => r.title).filter((t) => t !== "喝水");
    await h.at("2026-12-16", "06:30");
    await h.relogin();
    const today = (await h.call("elder", "GET", "/reminders/today")).body as { title: string; at: string }[];
    expect(others(today)).toEqual(["椅子伸展操", "長青唱歌班"]);
    await h.at("2026-12-17", "06:30");
    expect(others((await h.call("elder", "GET", "/reminders/today")).body)).toEqual(["幫盆栽澆水", "製作簡單聖誕吊飾"]);
  });
  it("兩次神經內科回診：北醫附醫、要帶的東西齊全、地點連到家屬貼的 Google 地圖", async () => {
    const visits = (await month("2027-01")).concat(await month("2027-03")).filter((a) => a.category === "medical" && a.visit);
    expect(visits.map((v) => `${v.date} ${v.time}`)).toEqual(["2027-01-14 10:00", "2027-03-11 10:00"]);
    for (const v of visits) {
      expect(v.visit).toMatchObject({ hospital: "臺北醫學大學附設醫院（北醫附醫）", department: "神經內科" });
      expect(v.bring).toEqual(["健保卡", "目前用藥清單", "日常照護紀錄本", "手機"]);
      expect(v.place).toBe("北醫附醫");
      expect(v.mapUrl).toBe("https://share.google/wHgLB74YFgI82oJar");
      expect(v.note).toContain("陪同");
    }
  });
  it("有地點的活動都有 Google 地圖連結；沒有地點的不亂給", async () => {
    const dec = await month("2026-12");
    const sing = dec.find((a) => a.date === "2026-12-16" && a.time === "15:00")!;
    expect(sing.mapUrl).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=23\.0003%2C120\.2142/);
    expect(dec.find((a) => a.date === "2026-12-16" && a.time === "10:00")!.mapUrl).toBeNull();
    // 帶我出門：1/14 回診那天的行程有北醫附醫的連結
    await h.at("2027-01-14", "06:30");
    await h.relogin();
    const plans = (await h.call("elder", "GET", "/travel/today")).body as { destinationName: string; mapUrl: string; summary: string }[];
    expect(plans.find((p) => p.destinationName === "北醫附醫")).toMatchObject({ mapUrl: "https://share.google/wHgLB74YFgI82oJar" });
    expect(((await h.call("elder", "GET", "/places")).body as { name: string; mapUrl: string }[]).find((p) => p.name === "北醫附醫")!.mapUrl).toBe("https://share.google/wHgLB74YFgI82oJar");
  });
  it("家屬可以貼 Google 地圖連結；不是 https 的網址不收", async () => {
    const base = { name: "女兒家", type: "friend", address: "臺北市大安區示範路 1 號", googlePlaceId: null, lat: null, lng: null, mode: "family", estimatedMinutes: 20, directions: [], note: "" };
    const ok = await h.call("family", "POST", "/places", { ...base, mapUrl: "https://maps.app.goo.gl/abc123" });
    expect(ok.status).toBe(200);
    expect((await h.call("family", "POST", "/places", { ...base, mapUrl: "javascript:alert(1)" })).status).toBe(400);
    const listed = ((await h.call("elder", "GET", "/places")).body as { name: string; mapUrl: string }[]).find((p) => p.name === "女兒家")!;
    expect(listed.mapUrl).toBe("https://maps.app.goo.gl/abc123");
  });
  it("唱歌班有地點、要帶水壺和歌本；戶外活動提醒有人陪同", async () => {
    const jan = await month("2027-01");
    const sing = jan.find((a) => a.date === "2027-01-06" && a.time === "15:00")!;
    expect(sing).toMatchObject({ title: "長青唱歌班", category: "social", place: "長青社區活動中心", bring: ["水壺", "歌本"] });
    const outdoor = [...jan, ...(await month("2027-02")), ...(await month("2027-03"))].filter((a) => /散步|踏青|採買/.test(a.title));
    expect(outdoor.length).toBeGreaterThan(0);
    for (const a of outdoor) {
      expect(a.note).toContain("陪同");
      expect(a.bring).toEqual(expect.arrayContaining(["水壺", "手機"]));
    }
  });
});

describe("提醒", () => {
  it("回診前一天 19:00、看診前 2 小時（08:00）提醒，當天說的話照規格", async () => {
    await h.at("2027-01-13", "19:00");
    expect(await h.current()).toMatchObject({ kind: "visit", speech: expect.stringMatching(/明天早上10點要去臺北醫學大學附設醫院看神經內科。記得帶健保卡、目前用藥清單、日常照護紀錄本、手機/) });
    await h.at("2027-01-14", "08:00");
    const o = await h.current();
    expect(o).toMatchObject({ kind: "visit", speech: expect.stringContaining(SPEECH_VISIT) });
    expect(o.lines).toContainEqual({ label: "要帶", value: "健保卡、目前用藥清單、日常照護紀錄本、手機" });
  });
  it("唱歌班前 30 分鐘提醒；2/10 停課當天不提醒唱歌班", async () => {
    await h.at("2027-01-06", "14:30");
    expect(await h.current()).toMatchObject({ kind: "event_soon", title: "長青唱歌班", speech: SPEECH_SING });
    await h.at("2027-02-10", "14:30");
    expect((await h.current())?.title ?? "").not.toContain("唱歌班");
  });
  it("依分類說不同的話：懷舊、運動、除夕、初一", async () => {
    const speechAt = async (d: string, t: string) => { await h.at(d, t); return (await h.current())?.speech as string; };
    expect(await speechAt("2027-03-16", "09:55")).toMatch(/^王奶奶，想不想看看以前的照片？.*翻閱學生時代相簿/);
    expect(await speechAt("2027-01-13", "09:55")).toMatch(/椅子伸展操。我們慢慢活動手腳，累了就休息喔！$/);
    expect(await speechAt("2027-02-05", "09:55")).toContain("今天是除夕，晚上要和家人圍爐喔！");
    expect(await speechAt("2027-02-06", "09:55")).toContain("王奶奶，新年快樂！");
  });
});

describe("活動紀錄", () => {
  const id = "demo-2027-03-16-1000";
  it("稍後提醒：10 分鐘後再叫一次；完成後不再提醒，記下完成時間", async () => {
    await h.at("2027-03-16", "09:56");
    expect((await h.call("elder", "POST", `/activities/${id}`, { status: "postponed" })).body).toMatchObject({ status: "postponed", completedAt: null });
    await h.at("2027-03-16", "10:06", 1);
    expect(await h.current()).toMatchObject({ kind: "event_soon", speech: "王奶奶，剛剛說等一下再做。現在要不要翻閱學生時代相簿？" });
    const done = (await h.call("elder", "POST", `/activities/${id}`, { status: "done" })).body;
    expect(done).toMatchObject({ status: "done", mood: null, participation: null });
    expect(Math.abs(new Date(done.completedAt).getTime() - h.ctx.clock.now().getTime())).toBeLessThan(1000);
    await h.at("2027-03-16", "10:20");
    expect(await h.current()).toBeNull();
  });
  it("不參加的活動不提醒", async () => {
    await h.at("2027-03-16", "14:00");
    await h.call("elder", "POST", "/activities/demo-2027-03-16-1500", { status: "skipped" });
    await h.at("2027-03-16", "14:55");
    expect(await h.current()).toBeNull();
  });
  it("心情、參與程度、勾選要帶的東西都只記長者自己選的", async () => {
    await h.at("2027-01-14", "09:00");
    const visit = "demo-2027-01-14-1000";
    await h.call("elder", "POST", `/activities/${visit}`, { checked: ["健保卡", "手機"] });
    await h.call("elder", "POST", `/activities/${visit}`, { status: "done", participation: "full", mood: "good" });
    const a = (await month("2027-01")).find((x) => x.id === visit)!;
    expect(a.record).toMatchObject({ status: "done", participation: "full", mood: "good", checked: ["健保卡", "手機"] });
    const other = (await month("2027-01")).find((x) => x.id === "demo-2027-01-14-1500")!;
    expect(other.record).toBeNull();
    expect((await h.call("elder", "POST", `/activities/${visit}`, { mood: "nope" })).status).toBe(400);
    expect((await h.call("elder", "POST", "/activities/nope", { status: "done" })).status).toBe(404);
  });
  it("照護者可以修改紀錄並加註記", async () => {
    await h.at("2027-03-16", "20:00");
    const r = await h.call("family", "PUT", `/activities/${id}`, { status: "skipped", participation: null, mood: null, note: "早上精神不好，改天再看" });
    expect(r.status).toBe(200);
    const a = (await month("2027-03", "family")).find((x) => x.id === id)!;
    expect(a.record).toMatchObject({ status: "skipped", note: "早上精神不好，改天再看", updatedBy: "family", completedAt: null });
    expect((await h.call("family", "PUT", `/activities/${id}`, { status: "done", participation: "some", mood: "okay", note: "" })).body).toMatchObject({ status: "done", participation: "some" });
  });
  it("家屬新增活動可以設定分類、要帶的東西、提前幾分鐘和自訂語音", async () => {
    const e = (await h.call("family", "POST", "/events", { title: "數字配對遊戲", type: "other", date: "2027-01-02", time: "16:00", note: "", placeId: null, address: null, visit: null, category: "cognitive", bring: ["老花眼鏡"], remindMinutes: 15, speech: "" })).body;
    const a = (await month("2027-01")).find((x) => x.id === e.id)!;
    expect(a).toMatchObject({ category: "cognitive", bring: ["老花眼鏡"] });
    await h.at("2027-01-02", "15:45");
    expect(await h.current()).toMatchObject({ title: "數字配對遊戲", speech: "王奶奶，我們一起玩個小遊戲好不好？再15分鐘，下午4點，數字配對遊戲。" });
    expect(activityPath(activityLink(a.title)!)).toBe("/elder/games/match");
  });
});

describe("示範時鐘", () => {
  it("時鐘快轉好幾個月，半夜的清理也不會把家屬登出（登入期限用真實時間）", async () => {
    await h.at("2027-03-31", "03:10");
    expect((await h.call("family", "GET", "/care-records")).status).toBe(200);
    expect((await h.call("elder", "GET", "/me")).status).toBe(200);
  });
});

describe("照護紀錄", () => {
  it("新增、修改、刪除；全部空白不能存", async () => {
    await h.at("2027-01-10", "20:00");
    const blank = { date: "2027-01-10", memory: "", mood: "", sleep: "", medication: "", selfCare: "", note: "" };
    expect((await h.call("family", "POST", "/care-records", blank)).status).toBe(400);
    const r = (await h.call("family", "POST", "/care-records", { ...blank, memory: "忘記早餐吃過了，提醒後想起來", sleep: "半夜醒來一次" })).body;
    expect(r).toMatchObject({ memory: "忘記早餐吃過了，提醒後想起來", author: "王小美" });
    expect((await h.call("family", "PUT", `/care-records/${r.id}`, { ...blank, memory: "忘記早餐吃過了", medication: "按時服藥" })).body).toMatchObject({ medication: "按時服藥", sleep: "" });
    expect((await h.call("family", "GET", "/care-records")).body).toHaveLength(1);
    expect((await h.call("elder", "GET", "/care-records")).status).toBe(404);
    expect((await h.call("family", "DELETE", `/care-records/${r.id}`)).status).toBe(200);
    expect((await h.call("family", "GET", "/care-records")).body).toEqual([]);
  });
});

describe("活動連結", () => {
  it("相簿、老歌、拼圖、配對連到對的功能", () => {
    const path = (t: string) => { const l = activityLink(t); return l && activityPath(l); };
    expect(path("翻閱童年相簿")).toBe("/elder/memory/childhood");
    expect(path("欣賞校園今昔照片")).toBe("/elder/memory/school");
    expect(path("翻閱醫療援助工作相簿")).toBe("/elder/memory/work");
    expect(path("欣賞故鄉街景")).toBe("/elder/memory/hometown");
    expect(path("翻閱春節照片")).toBe("/elder/memory/festival");
    expect(path("聽懷舊老歌")).toBe("/elder/songs");
    expect(path("簡單拼圖")).toBe("/elder/games/puzzle");
    expect(path("物品配對遊戲")).toBe("/elder/games/match");
    expect(path("整理今年的照片")).toBe("/elder/album");
    expect(path("回顧本月生活照片")).toBe("/elder/album");
    // 12 月：節日連「過年過節」、童年、校園、工作、家人、故鄉、音樂、遊戲
    for (const t of ["一起布置聖誕樹", "與孫子女製作聖誕卡片", "與家人一起搓湯圓", "品嚐湯圓、分享冬至回憶", "家庭平安夜聚會", "整理聖誕節照片", "翻閱過年過節相簿", "家庭迎新年活動"]) expect(path(t), t).toBe("/elder/memory/festival");
    expect(path("分享以前的校園生活")).toBe("/elder/memory/school");
    expect(path("聊聊以前助人的經驗")).toBe("/elder/memory/work");
    expect(path("整理家庭相簿")).toBe("/elder/memory/family");
    expect(path("欣賞故鄉老街照片")).toBe("/elder/memory/hometown");
    expect(path("聆聽聖誕歌曲")).toBe("/elder/songs");
    expect(path("長青唱歌班・聖誕歌曲同樂會")).toBe("/elder/songs");
    expect(path("水果名稱配對遊戲")).toBe("/elder/games/match");
    expect(path("回顧今年的家庭照片")).toBe("/elder/album");
    expect(path("在家休息")).toBeNull();
  });
  it("展示資料裡提到相簿、照片、老歌、拼圖、配對的活動都有連結", () => {
    const miss = DEMO_ACTIVITIES.filter((a) => /相簿|照片|老歌|拼圖|配對/.test(a.title) && !/拍攝/.test(a.title) && !activityLink(a.title)).map((a) => a.title);
    expect(miss).toEqual([]);
  });
});
