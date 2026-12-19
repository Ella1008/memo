import { EXPORT_DATASETS, measureChat, speechChars, twDateTime } from "@memo/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MockAi } from "../src/adapters/ai-mock.ts";
import { WhisperAsr } from "../src/adapters/asr.ts";
import { chatMetrics, chats, dailyReports, materials } from "../src/db/schema.ts";
import { DEMO } from "../src/db/seed.ts";
import { weekOf } from "../src/services/cognition.ts";
import { youthDecades } from "../src/services/recommend.ts";
import { deleteExpired } from "../src/services/scheduler.ts";
import { harness, type Harness } from "./helpers.ts";

let h: Harness;
beforeAll(async () => {
  h = await harness("2026-03-02", "09:00", false);
});
afterAll(() => h.close());

const consent = (scope: string, granted: boolean) => h.call("elder", "POST", "/consents", { scope, granted });

describe("對話量化指標", () => {
  it("中文以字為單位，標點空白不算", () => {
    expect(speechChars("今天，吃了 麵！")).toEqual(["今", "天", "吃", "了", "麵"]);
  });
  it("把先前說過的事再說一次算重複；短句不算", () => {
    const m = measureChat(["我年輕的時候在台南做裁縫", "好", "對", "我年輕時候在台南做裁縫喔", "今天天氣很好想去公園走走"]);
    expect(m.utterances).toBe(5);
    expect(m.repeatRatio).toBeCloseTo(1 / 3);
    expect(m.richness).toBeGreaterThan(0.5);
    expect(m.charsPerMinute).toBeNull();
  });
  it("說話時間夠長才算語速", () => {
    expect(measureChat(["一二三四五"], { chars: 5, ms: 2000 }).charsPerMinute).toBeNull();
    expect(measureChat(["一二三四五六七八九十"], { chars: 10, ms: 4000 }).charsPerMinute).toBe(150);
  });
  it("一週從星期一算起", () => {
    expect(weekOf("2026-03-02")).toBe("2026-03-02"); // 星期一
    expect(weekOf("2026-03-08")).toBe("2026-03-02"); // 星期日
  });

  it("有同意才存指標，只存數字；語速用說話時間算", async () => {
    const run = async () => {
      const { id } = (await h.call("elder", "POST", "/chats", { language: "國語" })).body;
      await h.call("elder", "POST", `/chats/${id}/messages`, { text: "我今天早上去市場買菜", speechMs: 4000 });
      await h.call("elder", "POST", `/chats/${id}/messages`, { text: "打字的這句不算語速" });
      await h.call("elder", "POST", `/chats/${id}/end`);
    };
    await h.ctx.db.delete(chatMetrics);
    await run();
    expect(await h.ctx.db.select().from(chatMetrics)).toHaveLength(0);
    await consent("chat_summary", true);
    await run();
    const [m] = await h.ctx.db.select().from(chatMetrics);
    expect(m).toMatchObject({ elderId: DEMO.elderId, date: "2026-03-02", utterances: 2, chars: 10 + 9 });
    expect(m!.charsPerMinute).toBeCloseTo(10 / 4 * 60);
    expect(JSON.stringify(m)).not.toContain("市場");
  });
  it("家屬看到每週的趨勢", async () => {
    const r = (await h.call("family", "GET", "/cognition")).body;
    expect(r.consent).toBe(true);
    expect(r.weeks.at(-1)).toMatchObject({ week: "2026-03-02", chats: 1, utterances: 2 });
    expect(r.weeks.at(-1).avgLength).toBeCloseTo(19 / 2);
  });
  it("長者看到的趨勢和家屬一樣，也看得到今日摘要", async () => {
    const [mine, theirs] = [(await h.call("elder", "GET", "/cognition")).body, (await h.call("family", "GET", "/cognition")).body];
    expect(mine).toMatchObject({ weeks: theirs.weeks, isDemo: true });
    const s = (await h.call("elder", "GET", "/summary")).body;
    expect(s.did).toContain("和米莫聊天 2 次");
    expect(s.text).toContain("和米莫聊天");
    expect((await h.app.inject({ method: "GET", url: "/api/elder/summary" })).statusCode).toBe(401);
  });
  it("speechMs 超過範圍會被拒絕", async () => {
    const { id } = (await h.call("elder", "POST", "/chats", { language: "國語" })).body;
    expect((await h.call("elder", "POST", `/chats/${id}/messages`, { text: "嗨", speechMs: 999_999 })).status).toBe(400);
    await h.call("elder", "POST", `/chats/${id}/end`);
  });
});

describe("回診提醒", () => {
  it("看診前一小時才開機，只提醒一次，不把前兩小時那次補播", async () => {
    const v = await harness("2026-03-02", "06:30");
    try {
      await v.at("2026-03-02", "09:00");
      const heard: string[] = [];
      for (let o = await v.current(); o && heard.length < 9; o = await v.current()) {
        if (o.kind === "visit") heard.push(o.speech);
        await v.call("elder", "POST", `/occurrences/${o.id}/respond`, { intent: o.needsResponse ? "done" : "shown", transcript: "", via: "button" });
      }
      expect(heard).toHaveLength(1);
      expect(heard[0]).toContain("再一個小時就要看診了");
    } finally {
      await v.close();
    }
  });
});

describe("保存期限", () => {
  it("對話紀錄 30 天、每日報告 90 天、量化指標一年", async () => {
    const now = twDateTime("2026-03-02", "03:00");
    const chat = (id: string, day: string) => ({ id, elderId: DEMO.elderId, language: "國語" as const, turns: [], startedAt: twDateTime(day, "10:00"), lastActiveAt: twDateTime(day, "10:10") });
    await h.ctx.db.insert(chats).values([chat("old-chat", "2026-01-30"), chat("new-chat", "2026-01-31")]);
    const report = (id: string, date: string) => ({ id, elderId: DEMO.elderId, date, sections: [], createdAt: now });
    await h.ctx.db.insert(dailyReports).values([report("old-report", "2025-12-01"), report("new-report", "2025-12-02")]);
    const metric = (id: string, date: string) => ({ id, elderId: DEMO.elderId, date, utterances: 1, chars: 5, richness: 1, repeatRatio: 0, charsPerMinute: null, createdAt: now });
    await h.ctx.db.insert(chatMetrics).values([metric("old-metric", "2025-03-01"), metric("new-metric", "2025-03-02")]);
    await deleteExpired(h.ctx, now);
    const ids = async (t: typeof chats | typeof dailyReports | typeof chatMetrics) => (await h.ctx.db.select({ id: t.id }).from(t)).map((r) => r.id);
    expect(await ids(chats)).toContain("new-chat");
    expect(await ids(chats)).not.toContain("old-chat");
    expect(await ids(dailyReports)).toEqual(expect.arrayContaining(["new-report"]));
    expect(await ids(dailyReports)).not.toContain("old-report");
    expect(await ids(chatMetrics)).toContain("new-metric");
    expect(await ids(chatMetrics)).not.toContain("old-metric");
  });
});

describe("匯出去識別化資料", () => {
  it("每一份都看不到姓名、電話、Email、地址", async () => {
    for (const k of Object.keys(EXPORT_DATASETS)) {
      const r = await h.app.inject({ method: "GET", url: `/api/family/export/${k}.csv`, cookies: h.cookies.family });
      expect(r.statusCode, k).toBe(200);
      expect(r.headers["content-type"]).toContain("text/csv");
      expect(r.headers["content-disposition"]).toContain(`memo-${k}-`);
      for (const secret of ["王秀蘭", "王奶奶", "王小美", "王大明", "林小姐", "0900-000-001", "daughter@example.com"]) expect(r.body, `${k} ${secret}`).not.toContain(secret);
    }
  });
  it("基本資料只留出生年代", async () => {
    const r = await h.app.inject({ method: "GET", url: "/api/family/export/profile", cookies: h.cookies.family });
    expect(r.body).toContain("1940");
    expect(r.body).not.toContain("1942");
  });
  it("不存在的資料集、長者端都拿不到", async () => {
    expect((await h.app.inject({ method: "GET", url: "/api/family/export/secrets.csv", cookies: h.cookies.family })).statusCode).toBe(400);
    expect((await h.app.inject({ method: "GET", url: "/api/family/export/chats.csv", cookies: h.cookies.elder })).statusCode).toBe(401);
  });
});

describe("依出生年代推薦、照片標籤", () => {
  it("1942 年生：推薦 10–30 歲聽的 1950–1970 年代", () => {
    expect(youthDecades(1942)).toEqual([1950, 1960, 1970]);
  });
  it("推薦的歌都在那幾個年代，照片附理由", async () => {
    const r = (await h.call("elder", "GET", "/recommendations")).body;
    expect(r.decades).toEqual([1950, 1960, 1970]);
    expect(r.songs.length).toBeGreaterThan(0);
    for (const s of r.songs) expect(r.decades).toContain(s.decade);
    expect(r.songs[0].reason).toMatch(/年代的歌，那時您.+歲/);
    expect(r.photos.length).toBeGreaterThan(0);
  });
  it("沒有 AI 時依說明文字加標籤", async () => {
    const t = await new MockAi().tagPhoto({ bytes: Buffer.alloc(0), mime: "image/jpeg", title: "除夕圍爐", place: "台南老家", category: "festival" });
    expect(t.tags).toContain("圍爐");
    expect(t.decade).toBeNull();
  });
  it("展示照片已經有標籤；家屬可以全部重新加", async () => {
    const photos = await h.ctx.db.select().from(materials).where(eq(materials.media, "photo"));
    expect(photos.some((p) => p.tags.length > 0 && p.tagSource === "rule")).toBe(true);
    const r = await h.call("family", "POST", "/materials/tags");
    expect(r.status).toBe(200);
    expect(r.body.count).toBe(photos.length);
  });
});

describe("Whisper 語音轉文字", () => {
  it("沒開 Whisper 時告訴前端改用瀏覽器辨識", async () => {
    const cfg = await h.app.inject({ method: "GET", url: "/api/config" });
    expect(cfg.json().providers.asr).toBe("browser");
    const form = new FormData();
    form.append("audio", new Blob([Buffer.from("x")], { type: "audio/webm" }), "a.webm");
    const r = await h.app.inject({ method: "POST", url: "/api/elder/transcribe", cookies: h.cookies.elder, payload: form });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe("asr_off");
  });
  it("國語指定 zh，台語、客語讓它自己判斷；都要繁體提示", async () => {
    const sent: FormData[] = [];
    const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => {
      sent.push(init!.body as FormData);
      return new Response(JSON.stringify({ text: " 我想去公園 " }), { status: 200 });
    });
    const asr = new WhisperAsr("key", "whisper-1", "https://example.test/v1/", fetcher as unknown as typeof fetch);
    expect(await asr.transcribe(Buffer.from("audio"), "audio/webm", "國語")).toBe("我想去公園");
    await asr.transcribe(Buffer.from("audio"), "audio/webm", "台語");
    expect(fetcher.mock.calls[0]![0]).toBe("https://example.test/v1/audio/transcriptions");
    expect(sent[0]!.get("language")).toBe("zh");
    expect(sent[1]!.get("language")).toBeNull();
    expect(String(sent[1]!.get("prompt"))).toContain("繁體中文");
  });
  it("開了 Whisper：錄音轉成文字，不是錄音檔就拒絕，服務壞掉回 502", async () => {
    const w = await harness("2026-03-02", "09:00", false, { ASR_PROVIDER: "whisper", OPENAI_API_KEY: "test-key" });
    try {
      const transcribe = vi.spyOn(w.ctx.asr!, "transcribe").mockResolvedValueOnce("我今天很好").mockRejectedValueOnce(new Error("down"));
      const post = (type: string) => {
        const form = new FormData();
        form.append("audio", new Blob([Buffer.from("fake-audio")], { type }), "a.webm");
        return w.app.inject({ method: "POST", url: "/api/elder/transcribe?language=台語", cookies: w.cookies.elder, payload: form });
      };
      const ok = await post("audio/webm");
      expect(ok.json()).toEqual({ text: "我今天很好" });
      expect(transcribe).toHaveBeenCalledWith(expect.any(Buffer), "audio/webm", "台語");
      expect((await post("text/plain")).statusCode).toBe(400);
      expect((await post("audio/webm")).statusCode).toBe(502);
      expect((await w.app.inject({ method: "GET", url: "/api/config" })).json().providers.asr).toBe("whisper");
    } finally {
      await w.close();
    }
  });
});
