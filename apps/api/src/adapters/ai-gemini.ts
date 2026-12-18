import type { Candidate } from "@memo/shared";
import { z } from "zod";
import { resolveAiDestination, type AiProvider, type ElderContext, type MaterialFacts, type MoodKey, type PhotoInput, type Turn } from "./ai.ts";
import {
  companionSystem, DESTINATION_SYSTEM, destinationUser, DestinationOut, languageNote, memoryQuestionUser, moodUser, MoodOut, summarizeSystem, summarizeUser,
  cleanTags, dailySummarySystem, dailySummaryUser, TAG_SYSTEM, tagUser, TagOut,
} from "./ai-prompts.ts";

const API = "https://generativelanguage.googleapis.com/v1beta/models";

type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
interface Content { role: "user" | "model"; parts: Part[] }
interface GenerateResponse {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
}

/** 免費額度忙碌（503）、超過次數（429）、伺服器錯誤與逾時都值得再試或換模型；金鑰或請求錯誤就不用 */
class GeminiError extends Error {
  constructor(message: string, readonly retryable: boolean) { super(message); }
}

export interface GeminiOptions {
  /** 依序嘗試：第一個是主要模型，其餘是備援 */
  models: string[];
  /** 單次請求逾時毫秒 */
  timeoutMs?: number;
  /** 主要模型忙碌時，等多久再試一次 */
  retryDelayMs?: number;
  fetch?: typeof fetch;
  onFallback?: (info: { from: string; to: string; reason: string }) => void;
}

export class GeminiAi implements AiProvider {
  readonly name = "gemini";
  #o: Required<Omit<GeminiOptions, "onFallback">> & Pick<GeminiOptions, "onFallback">;

  constructor(private apiKey: string, options: GeminiOptions) {
    // 金鑰只存在後端，放在標頭而不是網址，避免出現在紀錄裡
    this.#o = { timeoutMs: 10_000, retryDelayMs: 1_000, fetch: globalThis.fetch, ...options };
    if (!this.#o.models.length) throw new Error("至少要有一個 Gemini 模型");
  }

  async #once(model: string, body: object): Promise<string> {
    let res: Response;
    try {
      res = await this.#o.fetch(`${API}/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": this.apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.#o.timeoutMs),
      });
    } catch (err) {
      throw new GeminiError(`Gemini 連線失敗：${err instanceof Error ? err.message : String(err)}`, true);
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      const msg = /"message":\s*"([^"]*)"/.exec(detail)?.[1] ?? detail.slice(0, 200);
      // 404 代表這個模型名稱不存在或已下架，換備援模型
      throw new GeminiError(`Gemini ${res.status}：${msg}`, [404, 408, 429, 500, 502, 503, 504].includes(res.status));
    }
    const r = (await res.json()) as GenerateResponse;
    if (r.promptFeedback?.blockReason) throw new GeminiError(`Gemini 拒絕回覆：${r.promptFeedback.blockReason}`, false);
    const c = r.candidates?.[0];
    const text = (c?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("").trim();
    if (!text) throw new GeminiError(`Gemini 沒有回覆內容（${c?.finishReason ?? "無候選"}）`, false);
    return text;
  }

  /** 主要模型失敗會等一下再試一次，再失敗就依序換備援模型；都不行就丟錯，交給規則版 */
  async #generate(body: object): Promise<string> {
    const { models } = this.#o;
    let last: unknown;
    for (const [i, model] of models.entries()) {
      for (let attempt = 0; attempt < (i === 0 ? 2 : 1); attempt++) {
        try {
          return await this.#once(model, body);
        } catch (err) {
          last = err;
          if (!(err instanceof GeminiError) || !err.retryable) throw err;
          if (attempt === 0 && i === 0) await new Promise((r) => setTimeout(r, this.#o.retryDelayMs));
        }
      }
      const next = models[i + 1];
      if (next) this.#o.onFallback?.({ from: model, to: next, reason: last instanceof Error ? last.message : String(last) });
    }
    throw last;
  }

  #say(system: string, contents: Content[]) {
    return this.#generate({
      systemInstruction: { parts: [{ text: system }] },
      contents,
      // 陪伴對話要快，不需要長時間思考
      generationConfig: { thinkingConfig: { thinkingLevel: "minimal" } },
    });
  }

  async #json<S extends z.ZodType>(schema: S, system: string, contents: Content[]): Promise<z.output<S>> {
    const { $schema: _, ...jsonSchema } = z.toJSONSchema(schema) as Record<string, unknown>;
    const text = await this.#generate({
      systemInstruction: { parts: [{ text: system }] },
      contents,
      generationConfig: { thinkingConfig: { thinkingLevel: "minimal" }, responseMimeType: "application/json", responseJsonSchema: jsonSchema },
    });
    let raw: unknown;
    try { raw = JSON.parse(text); } catch { throw new Error("Gemini 回覆不是 JSON"); }
    const r = schema.safeParse(raw);
    if (!r.success) throw new Error("Gemini 回覆格式不符");
    return r.data;
  }

  chat(elder: ElderContext, language: string, history: Turn[], text: string) {
    return this.#say(companionSystem(elder, languageNote(language)), [
      ...history.map((t): Content => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: t.text }] })),
      { role: "user", parts: [{ text }] },
    ]);
  }
  summarize(elder: ElderContext, turns: Turn[]) {
    return this.#say(summarizeSystem(elder), [{ role: "user", parts: [{ text: summarizeUser(turns) }] }]);
  }
  memoryQuestion(elder: ElderContext, m: MaterialFacts, asked: string[]) {
    return this.#say(companionSystem(elder), [{ role: "user", parts: [{ text: memoryQuestionUser(m, asked) }] }]);
  }
  mood(elder: ElderContext, mood: MoodKey, note: string) {
    return this.#json(MoodOut, companionSystem(elder), [{ role: "user", parts: [{ text: moodUser(mood, note) }] }]);
  }
  async destination(text: string, candidates: Candidate[]) {
    const raw = await this.#json(DestinationOut, DESTINATION_SYSTEM, [{ role: "user", parts: [{ text: destinationUser(text, candidates) }] }]);
    return resolveAiDestination(raw, candidates);
  }
  dailySummary(elder: ElderContext, records: string[]) {
    return this.#say(dailySummarySystem(elder), [{ role: "user", parts: [{ text: dailySummaryUser(records) }] }]);
  }
  async tagPhoto(p: PhotoInput) {
    const raw = await this.#json(TagOut, TAG_SYSTEM, [{ role: "user", parts: [{ inlineData: { mimeType: p.mime, data: p.bytes.toString("base64") } }, { text: tagUser(p) }] }]);
    return cleanTags(raw);
  }
}
