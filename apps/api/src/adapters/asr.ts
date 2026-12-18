/**
 * 語音轉文字。預設用瀏覽器內建辨識（只有國語），設定 ASR_PROVIDER=whisper 後改由後端送 Whisper：
 * 能辨識國語、英語、日語等多種語言，口音與吵雜環境也比較穩。
 * 台語、客語 Whisper 沒有正式支援，會盡量轉成相近的中文字，準確度有限。
 * 錄音只在記憶體裡轉一次文字，不會存檔。
 */
import type { Language } from "@memo/shared";

export interface Asr {
  name: "browser" | "whisper";
  transcribe(audio: Buffer, mime: string, language: Language): Promise<string>;
}

/** Whisper 的 language 參數；台語、客語不指定，讓它自己判斷 */
const WHISPER_LANG: Record<Language, string | null> = { 國語: "zh", 台語: null, 客語: null };
/** 提示詞：讓它輸出繁體中文，並認得常出現的詞 */
const PROMPT: Record<Language, string> = {
  國語: "以下是長輩用國語說的話，請用繁體中文。米莫、吃藥、回診、北醫附醫、孫子、女兒。",
  台語: "以下是長輩用台語說的話，請用繁體中文寫出意思。米莫、食藥、看醫生、阮查某囝。",
  客語: "以下是長輩用客語說的話，請用繁體中文寫出意思。米莫、食藥仔、看醫生。",
};

export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

export class WhisperAsr implements Asr {
  readonly name = "whisper";
  constructor(
    private apiKey: string,
    private model: string,
    private baseUrl: string,
    private fetcher: typeof fetch = fetch,
  ) {}

  async transcribe(audio: Buffer, mime: string, language: Language): Promise<string> {
    const form = new FormData();
    const ext = mime.includes("mp4") ? "mp4" : mime.includes("ogg") ? "ogg" : mime.includes("wav") ? "wav" : "webm";
    form.append("file", new Blob([new Uint8Array(audio)], { type: mime }), `speech.${ext}`);
    form.append("model", this.model);
    form.append("response_format", "json");
    form.append("prompt", PROMPT[language]);
    const lang = WHISPER_LANG[language];
    if (lang) form.append("language", lang);
    const r = await this.fetcher(`${this.baseUrl.replace(/\/$/, "")}/audio/transcriptions`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.apiKey}` },
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    if (!r.ok) throw new Error(`Whisper ${r.status}`);
    const data = (await r.json()) as { text?: string };
    return (data.text ?? "").trim();
  }
}
