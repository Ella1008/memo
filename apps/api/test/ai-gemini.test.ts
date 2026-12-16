import { describe, expect, it } from "vitest";
import { GeminiAi } from "../src/adapters/ai-gemini.ts";

const elder = { nickname: "王奶奶", birthYear: 1945, birthplace: "台南", schools: [], occupation: "", interests: [], sensitiveTopics: [] };
const ok = (text: string) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }] }), { status: 200 });
const err = (status: number) => new Response(JSON.stringify({ error: { message: "busy" } }), { status });

/** 依序回傳排好的回應，並記下呼叫了哪個模型與送出的內容 */
function fakeFetch(responses: (Response | Error)[]) {
  const calls: { model: string; key: string | null; body: any }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ model: /models\/([^:]+):/.exec(url)![1]!, key: new Headers(init.headers).get("x-goog-api-key"), body: JSON.parse(init.body as string) });
    const r = responses.shift();
    if (!r) throw new Error("沒有更多回應");
    if (r instanceof Error) throw r;
    return r;
  }) as unknown as typeof fetch;
  return { fn, calls };
}
const make = (responses: (Response | Error)[], onFallback?: (i: { from: string; to: string }) => void) => {
  const f = fakeFetch(responses);
  return { ai: new GeminiAi("test-key", { models: ["main", "backup"], retryDelayMs: 0, fetch: f.fn, onFallback }), calls: f.calls };
};

describe("Gemini", () => {
  it("金鑰放在標頭，聊天紀錄轉成 Gemini 的角色", async () => {
    const { ai, calls } = make([ok("天氣冷，多穿一點喔。")]);
    expect(await ai.chat(elder, "國語", [{ role: "assistant", text: "早安" }], "好冷")).toBe("天氣冷，多穿一點喔。");
    expect(calls[0]).toMatchObject({ model: "main", key: "test-key" });
    expect(calls[0]!.body.contents.map((c: { role: string }) => c.role)).toEqual(["model", "user"]);
    expect(calls[0]!.body.systemInstruction.parts[0].text).toContain("米莫");
  });

  it("忙碌時先重試主要模型，再換備援模型", async () => {
    const fallbacks: { from: string; to: string }[] = [];
    const { ai, calls } = make([err(503), err(429), ok("我在這裡陪您。")], (i) => fallbacks.push(i));
    expect(await ai.chat(elder, "國語", [], "你好")).toBe("我在這裡陪您。");
    expect(calls.map((c) => c.model)).toEqual(["main", "main", "backup"]);
    expect(fallbacks).toMatchObject([{ from: "main", to: "backup" }]);
  });

  it("連線失敗也會重試", async () => {
    const { ai, calls } = make([new Error("timeout"), ok("好的。")]);
    expect(await ai.chat(elder, "國語", [], "你好")).toBe("好的。");
    expect(calls.map((c) => c.model)).toEqual(["main", "main"]);
  });

  it("全部失敗就丟錯，交給規則版", async () => {
    const { ai, calls } = make([err(503), err(503), err(503)]);
    await expect(ai.chat(elder, "國語", [], "你好")).rejects.toThrow("Gemini 503");
    expect(calls).toHaveLength(3);
  });

  it("金鑰錯誤不重試、不換模型", async () => {
    const { ai, calls } = make([err(403)]);
    await expect(ai.chat(elder, "國語", [], "你好")).rejects.toThrow("Gemini 403");
    expect(calls).toHaveLength(1);
  });

  it("結構化回覆要符合格式，清單外的地點會被丟掉", async () => {
    const { ai, calls } = make([
      ok(JSON.stringify({ reply: "我陪您。", activity: "family" })),
      ok(JSON.stringify({ reply: "我陪您。", activity: "dance" })),
      ok(JSON.stringify({ intent: "navigate", candidate_keys: ["place:evil", "place:home"], place_query: null })),
    ]);
    expect(await ai.mood(elder, "sad", "")).toEqual({ reply: "我陪您。", activity: "family" });
    expect(calls[0]!.body.generationConfig).toMatchObject({ responseMimeType: "application/json" });
    expect(calls[0]!.body.generationConfig.responseJsonSchema.$schema).toBeUndefined();
    await expect(ai.mood(elder, "sad", "")).rejects.toThrow("格式不符");
    const home = { key: "place:home", name: "我的家", type: "home" as const, hints: [], eventTime: null, placeId: "home" };
    expect(await ai.destination("我要回家", [home])).toEqual({ status: "matched", key: "place:home" });
  });
});
