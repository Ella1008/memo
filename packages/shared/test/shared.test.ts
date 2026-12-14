import { describe, expect, it } from "vitest";
import {
  estimateMinutes, suggestDeparture, twDateTime, twDate, twTime, addDays, spokenTime, longDate,
  parseReminder, parseDeparture, parseYesNo, parseNav, needsHelp, matchDestination, looksLikePlace, destinationPhrase,
  parseSongCommand, onFix, initialNav, distanceToPath, distanceMeters, decodePolyline, googleMapsAppUrl,
  type Candidate, type NavRoute, type SongLike,
} from "../src/index.ts";

describe("台灣時間", () => {
  it("不受伺服器時區影響", () => {
    const at = new Date("2026-01-04T23:30:00Z");
    expect(twDate(at)).toBe("2026-01-05");
    expect(twTime(at)).toBe("07:30");
  });
  it("跨月跨年", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });
  it("念出來的說法", () => {
    expect(spokenTime("09:30")).toBe("早上9點半");
    expect(spokenTime("12:00")).toBe("中午12點");
    expect(spokenTime("14:05")).toBe("下午2點5分");
    expect(spokenTime("00:10")).toBe("凌晨12點10分");
    expect(longDate("2026-01-05")).toBe("1月5日 星期一");
  });
});

describe("出發時間", () => {
  const base = { mode: "walk" as const, mapsMinutes: null, familyMinutes: null, straightMeters: null, walkPaceFactor: 1.3 };
  it("事件時間 − 行程 − 緩衝", () => {
    expect(twTime(suggestDeparture(twDateTime("2026-01-05", "10:00"), 20, 10))).toBe("09:30");
    // 往前取到 5 分鐘的整數，不會因為取整而遲到
    expect(twTime(suggestDeparture(twDateTime("2026-01-05", "15:00"), 9, 10))).toBe("14:40");
  });
  it("清晨的行程會回到前一天", () => {
    const d = suggestDeparture(twDateTime("2026-01-05", "00:15"), 20, 10);
    expect(`${twDate(d)} ${twTime(d)}`).toBe("2026-01-04 23:45");
  });
  it("負數輸入不會讓出發時間晚於行程", () => {
    const at = twDateTime("2026-01-05", "10:00");
    expect(suggestDeparture(at, -5, -5).getTime()).toBe(at.getTime());
  });
  it("走路套用步速係數", () => {
    expect(estimateMinutes({ ...base, mapsMinutes: 10 })).toEqual({ minutes: 13, source: "maps" });
  });
  it("走路取地圖與家屬預估較長的", () => {
    expect(estimateMinutes({ ...base, mapsMinutes: 10, familyMinutes: 25 })).toEqual({ minutes: 25, source: "family" });
    expect(estimateMinutes({ ...base, mapsMinutes: 30, familyMinutes: 25 })).toEqual({ minutes: 39, source: "maps" });
  });
  it("大眾運輸以即時班次為準，不乘步速", () => {
    expect(estimateMinutes({ ...base, mode: "transit", mapsMinutes: 18, familyMinutes: 40 })).toEqual({ minutes: 18, source: "maps" });
  });
  it("地圖失敗依序退回家屬預估、直線距離、預設值", () => {
    expect(estimateMinutes({ ...base, familyMinutes: 15 }).source).toBe("family");
    expect(estimateMinutes({ ...base, straightMeters: 1000 })).toEqual({ minutes: 30, source: "distance" });
    expect(estimateMinutes(base)).toEqual({ minutes: 30, source: "default" });
  });
});

describe("提醒回應", () => {
  it.each([
    ["吃了", "done"], ["我吃過了", "done"], ["好", "done"], ["等一下", "later"], ["待會再吃", "later"],
    ["還沒吃", "later"], ["我不想吃", "later"], ["不確定", "unsure"], ["好像吃了", "unsure"], ["我忘記有沒有吃了", "unsure"],
    ["吃了沒", "unsure"], ["不知道了", "unsure"], ["今天天氣真好", "unknown"], ["", "unknown"],
  ])("「%s」→ %s", (t, want) => expect(parseReminder(t)).toBe(want));
  it.each([
    ["好", "ack"], ["我知道了", "ack"], ["請家人陪我", "companion"], ["好，請女兒陪我", "companion"],
    ["我不想去", "unsure"], ["不好", "unsure"], ["不知道", "unsure"], ["嗯嗯啊啊", "unknown"],
  ])("出門「%s」→ %s", (t, want) => expect(parseDeparture(t)).toBe(want));
  it.each([
    ["是", "yes"], ["對啊", "yes"], ["好的", "yes"], ["嗯，走吧", "yes"], ["要去", "yes"],
    ["不是", "no"], ["不要", "no"], ["我要去別的地方", "no"], ["是不是", "unknown"], ["對不起", "unknown"],
    ["好痛", "unknown"], ["要不要", "unknown"], ["我要喝水", "unknown"], ["不知道", "unknown"],
  ])("是否「%s」→ %s", (t, want) => expect(parseYesNo(t)).toBe(want));
  it.each([
    ["好了", "next"], ["下一步", "next"], ["再說一次", "repeat"], ["我迷路了", "lost"], ["還沒到", "unknown"],
    ["我不去了", "stop"], ["上一步", "back"],
  ])("帶路「%s」→ %s", (t, want) => expect(parseNav(t)).toBe(want));
  it("求助用語", () => {
    expect(needsHelp("我胸口痛")).toBe(true);
    expect(needsHelp("今天有點不舒服")).toBe(true);
    expect(needsHelp("我沒有不舒服")).toBe(false);
    expect(needsHelp("今天吃了麵")).toBe(false);
  });
});

const place = (id: string, name: string, type: Candidate["type"], extra: Partial<Candidate> = {}): Candidate => ({
  key: `place:${id}`, name, type, hints: [], eventTime: null, placeId: id, ...extra,
});
describe("語音目的地", () => {
  const h1 = place("h1", "安心醫院", "hospital");
  const h2 = place("h2", "康福診所", "hospital");
  const friend = place("f1", "王阿姨家", "friend");
  const home = place("home", "我的家", "home");
  const club = place("c1", "長青活動中心", "community");
  const all = [h1, h2, friend, home, club];
  const visit: Candidate = { key: "event:e1", name: "安心醫院", type: "hospital", hints: ["心臟科回診"], eventTime: "10:00", placeId: "h1" };

  it("指名的地方", () => {
    expect(matchDestination("帶我去找王阿姨", all)).toEqual({ status: "matched", key: "place:f1" });
    expect(matchDestination("我想回家", all)).toEqual({ status: "matched", key: "place:home" });
    expect(matchDestination("我要去社區活動", all)).toEqual({ status: "matched", key: "place:c1" });
  });
  it("兩間醫院又沒有約診時不猜", () => {
    expect(matchDestination("帶我去看醫生", all)).toEqual({ status: "ambiguous", keys: ["place:h1", "place:h2"] });
  });
  it("今天有回診就選那一間，並保留行程資訊", () => {
    expect(matchDestination("帶我去看醫生", [...all, visit])).toEqual({ status: "matched", key: "event:e1" });
    expect(matchDestination("帶我去安心醫院", [...all, visit])).toEqual({ status: "matched", key: "event:e1" });
  });
  it("否定句不導航", () => {
    expect(matchDestination("我不想回家", all).status).toBe("not_navigation");
    expect(matchDestination("不要帶我去醫院", all).status).toBe("not_navigation");
  });
  it("聊天內容不導航", () => {
    expect(matchDestination("今天天氣很好", all).status).toBe("not_navigation");
    expect(matchDestination("", all).status).toBe("not_navigation");
  });
  it("沒有這個人或還沒設定住家時，回找不到", () => {
    expect(matchDestination("帶我去找李伯伯", all)).toEqual({ status: "not_found", query: "李伯伯" });
    expect(matchDestination("我想回家", [h1])).toMatchObject({ status: "not_found" });
  });
  it("只有像地點的詞才拿去地圖搜尋", () => {
    expect(looksLikePlace(destinationPhrase("帶我去東門市場好不好"))).toBe(true);
    expect(looksLikePlace(destinationPhrase("帶我去找李伯伯"))).toBe(false);
  });
});

describe("語音點歌", () => {
  const s = (id: string, title: string, artist: string, language: string, decade: number, favorite = false): SongLike =>
    ({ id, title, artist, language, decade, category: "", favorite });
  const songs = [s("1", "望春風", "純純", "台語", 1930, true), s("2", "月亮代表我的心", "鄧麗君", "國語", 1970), s("3", "小城故事", "鄧麗君", "國語", 1970)];
  it.each([
    ["我要聽望春風", ["1"]], ["放鄧麗君的歌", ["2", "3"]], ["我想聽台語歌", ["1"]], ["七十年代的國語歌", ["2", "3"]],
    ["民國六十年代的歌", ["2", "3"]], ["放我最愛的歌", ["1"]],
  ])("「%s」", (t, ids) => expect(parseSongCommand(t, songs)).toMatchObject({ type: "play", songIds: ids }));
  it("控制與聽不懂", () => {
    expect(parseSongCommand("下一首", songs).type).toBe("next");
    expect(parseSongCommand("暫停", songs).type).toBe("pause");
    expect(parseSongCommand("我要聽客語歌", songs).type).toBe("unknown");
  });
});

describe("導航引擎", () => {
  const start = { lat: 23, lng: 120.2 };
  const corner = { lat: 23.001, lng: 120.2 };
  const dest = { lat: 23.001, lng: 120.202 };
  const route: NavRoute = {
    path: [start, corner, dest], destination: dest,
    steps: [{ text: "直走", source: "map", end: corner }, { text: "右轉", source: "map", end: dest }],
  };
  const fix = (lat: number, lng: number, accuracy = 10) => ({ lat, lng, accuracy });

  it("走到轉角就前進", () => {
    const r = onFix(initialNav, route, fix(23.00095, 120.2));
    expect(r.signal).toBe("advance");
    expect(r.state.step).toBe(1);
  });
  it("要連續兩次偏離才重新規劃", () => {
    const off = fix(23.0005, 120.201);
    expect(distanceToPath(off, route.path)).toBeGreaterThan(50);
    const a = onFix(initialNav, route, off);
    expect(a.signal).toBeNull();
    expect(onFix(a.state, route, off).signal).toBe("off_route");
    const back = onFix(a.state, route, fix(23.0005, 120.2));
    expect(onFix(back.state, route, off).signal).toBeNull();
  });
  it("30 公尺內算抵達，只報一次", () => {
    const r = onFix({ ...initialNav, step: 0 }, route, fix(23.001, 120.2018));
    expect(r.signal).toBe("arrived");
    expect(onFix(r.state, route, fix(23.001, 120.2018)).signal).toBeNull();
  });
  it("誤差太大的定位不採用", () => {
    expect(onFix(initialNav, route, fix(23.01, 120.3, 500))).toEqual({ state: initialNav, signal: null });
  });
  it("家屬步驟沒有座標時不自動前進", () => {
    const r: NavRoute = { ...route, steps: [{ text: "走到土地公廟", source: "family", end: null }, route.steps[1]!] };
    expect(onFix(initialNav, r, fix(23.001, 120.2)).signal).toBeNull();
  });
  it("距離與折線解碼", () => {
    expect(distanceMeters(start, corner)).toBeCloseTo(111, 0);
    expect(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toEqual([
      { lat: 38.5, lng: -120.2 }, { lat: 40.7, lng: -120.95 }, { lat: 43.252, lng: -126.453 },
    ]);
  });
  it("Google 地圖 App 連結", () => {
    expect(googleMapsAppUrl(dest, "", "walk")).toBe("https://www.google.com/maps/dir/?api=1&destination=23.001%2C120.202&travelmode=walking");
  });
});
