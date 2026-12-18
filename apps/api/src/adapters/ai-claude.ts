import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { Candidate } from "@memo/shared";
import { resolveAiDestination, type AiProvider, type ElderContext, type MaterialFacts, type MoodKey, type PhotoInput, type Turn } from "./ai.ts";
import {
  companionSystem, DESTINATION_SYSTEM, destinationUser, DestinationOut, languageNote, memoryQuestionUser, moodUser, MoodOut, summarizeSystem, summarizeUser,
  cleanTags, dailySummarySystem, dailySummaryUser, TAG_SYSTEM, tagUser, TagOut,
} from "./ai-prompts.ts";

export class ClaudeAi implements AiProvider {
  readonly name = "claude";
  #client: Anthropic;

  constructor(private model: string, client?: Anthropic) {
    // 憑證由 SDK 從環境讀取（ANTHROPIC_API_KEY 或 ant auth login），只存在後端
    this.#client = client ?? new Anthropic({ timeout: 25_000, maxRetries: 1 });
  }
  #base() {
    return {
      model: this.model,
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01" as const],
      // 模型因安全分類拒答時，由 API 自動改用備援模型
      fallbacks: "default" as const,
    };
  }
  #system(elder: ElderContext, extra = ""): Anthropic.Beta.BetaTextBlockParam[] {
    return [{ type: "text", text: companionSystem(elder, extra), cache_control: { type: "ephemeral" } }];
  }
  async #say(system: Anthropic.Beta.BetaTextBlockParam[], messages: Anthropic.Beta.BetaMessageParam[]): Promise<string> {
    const r = await this.#client.beta.messages.create({ ...this.#base(), system, messages, output_config: { effort: "low" } });
    if (r.stop_reason === "refusal") throw new Error("Claude 拒絕回覆");
    const text = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();
    if (!text) throw new Error("Claude 沒有回覆內容");
    return text;
  }

  chat(elder: ElderContext, language: string, history: Turn[], text: string) {
    return this.#say(this.#system(elder, languageNote(language)), [
      ...history.map((t) => ({ role: t.role, content: t.text })),
      { role: "user", content: text },
    ]);
  }
  summarize(elder: ElderContext, turns: Turn[]) {
    return this.#say([{ type: "text", text: summarizeSystem(elder) }], [{ role: "user", content: summarizeUser(turns) }]);
  }
  memoryQuestion(elder: ElderContext, m: MaterialFacts, asked: string[]) {
    return this.#say(this.#system(elder), [{ role: "user", content: memoryQuestionUser(m, asked) }]);
  }
  async mood(elder: ElderContext, mood: MoodKey, note: string) {
    const r = await this.#client.beta.messages.parse({
      ...this.#base(),
      system: this.#system(elder),
      messages: [{ role: "user", content: moodUser(mood, note) }],
      output_config: { effort: "low", format: betaZodOutputFormat(MoodOut) },
    });
    if (!r.parsed_output) throw new Error("Claude 心情回覆格式不符");
    return r.parsed_output;
  }
  async destination(text: string, candidates: Candidate[]) {
    const r = await this.#client.beta.messages.parse({
      ...this.#base(),
      system: DESTINATION_SYSTEM,
      messages: [{ role: "user", content: destinationUser(text, candidates) }],
      output_config: { effort: "low", format: betaZodOutputFormat(DestinationOut) },
    });
    if (!r.parsed_output) throw new Error("Claude 目的地解析格式不符");
    return resolveAiDestination(r.parsed_output, candidates);
  }
  dailySummary(elder: ElderContext, records: string[]) {
    return this.#say([{ type: "text", text: dailySummarySystem(elder) }], [{ role: "user", content: dailySummaryUser(records) }]);
  }
  async tagPhoto(p: PhotoInput) {
    const mime = p.mime as "image/jpeg" | "image/png" | "image/webp" | "image/gif";
    const r = await this.#client.beta.messages.parse({
      ...this.#base(),
      system: TAG_SYSTEM,
      messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: mime, data: p.bytes.toString("base64") } }, { type: "text", text: tagUser(p) }] }],
      output_config: { effort: "low", format: betaZodOutputFormat(TagOut) },
    });
    if (!r.parsed_output) throw new Error("Claude 標籤格式不符");
    return cleanTags(r.parsed_output);
  }
}
