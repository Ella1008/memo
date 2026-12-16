import { activityLink, activityPath, addDays, twWeekday, WEEKDAYS } from "@memo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { classify, DEMO_ACTIVITIES } from "../src/db/demo-calendar.ts";
import { calendarEvents, visitInfos } from "../src/db/schema.ts";
import { harness, seedForTest, type Harness } from "./helpers.ts";

/** 王奶奶 2027 年 1–3 月的展示行事曆。這裡只用展示資料，不加測試用的當天行程 */
let h: Harness;
beforeAll(async () => { h = await harness("2027-01-01", "06:30", false); });
afterAll(() => h.close());
beforeEach(async () => {
  await seedForTest(h.ctx, null);
  await h.at("2027-01-01", "06:30");
});

type Activity = { id: string; title: string; date: string; time: string; category: string; place: string | null; bring: string[]; note: string; visit: { hospital: string; department: string; bring: string[] } | null; record: { status: string; completedAt: string | null; participation: string | null; mood: string | null; checked: string[]; note: string; updatedBy: string } | null };
const month = async (m: string, who: "elder" | "family" = "elder") => (await h.call(who, "GET", who === "elder" ? `/calendar?month=${m}` : `/activities?month=${m}`)).body as Activity[];
const SPEECH_VISIT = "王奶奶，今天早上要去北醫附醫神經內科看醫生喔！記得帶健保卡、用藥清單和日常照護紀錄本。";
const SPEECH_SING = "王奶奶，今天下午有唱歌班喔！記得帶水壺和歌本。";

describe("展示資料：90 天、182 項活動", () => {
  it("2027/1/1 到 3/31 每天都有 10:00 與 15:00，另有除夕與元宵兩個晚上的活動", () => {
    expect(DEMO_ACTIVITIES).toHaveLength(182);
    expect(new Set(DEMO_ACTIVITIES.map((a) => a.id)).size).toBe(182);
    const dates = [...new Set(DEMO_ACTIVITIES.map((a) => a.date))];
    expect(dates).toHaveLength(90);
    dates.forEach((d, i) => expect(d).toBe(addDays("2027-01-01", i)));
    for (const d of dates) expect(DEMO_ACTIVITIES.filter((a) => a.date === d).map((a) => a.time).slice(0, 2)).toEqual(["10:00", "15:00"]);
    expect(DEMO_ACTIVITIES.filter((a) => !["10:00", "15:00"].includes(a.time)).map((a) => [a.date, a.time, a.title])).toEqual([
      ["2027-02-05", "18:00", "與家人圍爐吃年夜飯"],
      ["2027-02-20", "18:30", "家人陪同欣賞元宵花燈，依體力決定是否外出"],
    ]);
    expect(DEMO_ACTIVITIES.every((a) => /^\d{4}-\d{2}-\d{2}$/.test(a.date) && /^\d{2}:\d{2}$/.test(a.time))).toBe(true);
  });
  it("資料寫的星期和日期算出來的一致", () => {
    for (const a of DEMO_ACTIVITIES) expect(`${a.date} ${a.weekday}`).toBe(`${a.date} ${WEEKDAYS[twWeekday(a.date)]}`);
  });
  it("沒有每天固定的作息：同一個活動最多出現在 12 天（每週三唱歌班）", () => {
    const days = new Map<string, number>();
    for (const a of DEMO_ACTIVITIES) days.set(a.title, (days.get(a.title) ?? 0) + 1);
    expect(Math.max(...days.values())).toBe(12);
    expect([...days].filter(([, n]) => n === 12).map(([t]) => t)).toEqual(["長青唱歌班"]);
  });
  it("每週三下午唱歌班，春節 2/10 停課", () => {
    const wednesdays = [...new Set(DEMO_ACTIVITIES.map((a) => a.date))].filter((d) => twWeekday(d) === 3);
    expect(wednesdays).toHaveLength(13);
    for (const d of wednesdays) {
      const pm = DEMO_ACTIVITIES.find((a) => a.date === d && a.time === "15:00")!;
      if (d === "2027-02-10") expect(pm.title).not.toContain("唱歌班");
      else expect(pm.title).toBe("長青唱歌班");
    }
  });
  it("八種分類都有用到；節日、回診分得對", () => {
    const cats = new Set(DEMO_ACTIVITIES.map((a) => classify(a.title)));
    expect([...cats].sort()).toEqual(["cognitive", "family", "festival", "life", "medical", "nostalgia", "physical", "social"]);
    expect(classify("北醫附醫神經內科回診（失智症定期追蹤）")).toBe("medical");
    expect(classify("貼春聯")).toBe("festival");
    expect(classify("家人陪同欣賞元宵花燈，依體力決定是否外出")).toBe("festival");
    expect(classify("長青唱歌班")).toBe("social");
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
    expect(await month("2026-12")).toEqual([]);
  });
  it("兩次神經內科回診：北醫附醫、要帶的東西齊全、沒有編造地址", async () => {
    const visits = (await month("2027-01")).concat(await month("2027-03")).filter((a) => a.category === "medical" && a.visit);
    expect(visits.map((v) => `${v.date} ${v.time}`)).toEqual(["2027-01-14 10:00", "2027-03-11 10:00"]);
    for (const v of visits) {
      expect(v.visit).toMatchObject({ hospital: "臺北醫學大學附設醫院（北醫附醫）", department: "神經內科" });
      expect(v.bring).toEqual(["健保卡", "目前用藥清單", "日常照護紀錄本", "手機"]);
      expect(v.place).toBeNull();
      expect(v.note).toContain("陪同");
    }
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
  it("回診前一天 19:00、當天 08:30 提醒，當天說的話照規格", async () => {
    await h.at("2027-01-13", "19:00");
    expect(await h.current()).toMatchObject({ kind: "visit", speech: expect.stringMatching(/明天早上10點要去臺北醫學大學附設醫院看神經內科。記得帶健保卡、目前用藥清單、日常照護紀錄本、手機/) });
    await h.at("2027-01-14", "08:30");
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
    expect(path("在家休息")).toBeNull();
  });
  it("展示資料裡提到相簿、照片、老歌、拼圖、配對的活動都有連結", () => {
    const miss = DEMO_ACTIVITIES.filter((a) => /相簿|照片|老歌|拼圖|配對/.test(a.title) && !/拍攝/.test(a.title) && !activityLink(a.title)).map((a) => a.title);
    expect(miss).toEqual([]);
  });
});
