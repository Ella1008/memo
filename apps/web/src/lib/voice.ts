/**
 * 語音管理：同一時間只有一個人說話、一個人聽。
 * 全螢幕提醒可以「接手」語音，期間一般頁面的說與聽會等它結束。
 * 語音辨識與播報目前用瀏覽器內建的 Web Speech API（國語 zh-TW）。
 */
import { createStore } from "./store.ts";

interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}
const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
const RecognitionCtor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
/** 自動測試用：不真的發聲與收音，其他流程完全相同 */
const silent = () => localStorage.getItem("memo.speech") === "silent";

export const voice = createStore({
  speaking: false,
  listening: false,
  interim: "",
  lastSaid: "",
  /** denied：沒有麥克風權限；unsupported：瀏覽器不支援 */
  mic: (RecognitionCtor ? "ok" : "unsupported") as "ok" | "denied" | "unsupported",
});

type Level = "page" | "overlay";
let owner: Level = "page";
let released: Promise<void> = Promise.resolve();
let release = () => {};

export function takeVoice(): () => void {
  if (owner === "page") released = new Promise((r) => (release = r));
  owner = "overlay";
  stopVoice();
  return () => {
    owner = "page";
    stopVoice();
    release();
  };
}
async function turn(level: Level) {
  while (level === "page" && owner === "overlay") await released;
}

export const overlayActive = () => owner === "overlay";
export const voiceFree = () => turn("page");

let speakToken = 0;
let stopListening: (() => void) | null = null;

export function stopVoice() {
  speakToken++;
  window.speechSynthesis?.cancel();
  stopListening?.();
  voice.set({ speaking: false });
}

/** 頁面離開時用：不會打斷正在播的全螢幕提醒 */
export const stopPageVoice = () => {
  if (owner === "page") stopVoice();
};

/** 說完才 resolve；被打斷時回 false */
export async function say(text: string, level: Level = "page"): Promise<boolean> {
  if (!text) return true;
  await turn(level);
  stopVoice();
  const token = speakToken;
  voice.set({ speaking: true, lastSaid: text });
  if (silent() || !window.speechSynthesis) {
    await new Promise((r) => setTimeout(r, silent() ? 30 : text.length * 220));
  } else {
    await new Promise<void>((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "zh-TW";
      u.rate = 0.85;
      const v = speechSynthesis.getVoices().find((x) => x.lang.replace("_", "-") === "zh-TW");
      if (v) u.voice = v;
      u.onend = u.onerror = () => resolve();
      // 有些裝置沒有中文語音時不會觸發 onend，避免整個流程卡住
      setTimeout(resolve, 4000 + text.length * 420);
      speechSynthesis.speak(u);
    });
  }
  if (token !== speakToken) return false;
  voice.set({ speaking: false });
  return true;
}

/** 聽一句話。回傳 null 代表沒聽到、被打斷或無法收音。 */
export async function listen(level: Level = "page", timeoutMs = 12_000): Promise<string | null> {
  await turn(level);
  stopListening?.();
  return new Promise((resolve) => {
    let done = false;
    let rec: Recognition | null = null;
    const finish = (text: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      window.removeEventListener("memo:hear", onSimulated);
      stopListening = null;
      rec?.abort();
      voice.set({ listening: false, interim: "" });
      resolve(text);
    };
    const onSimulated = (e: Event) => finish((e as CustomEvent<string>).detail);
    const timer = setTimeout(() => finish(null), timeoutMs);
    stopListening = () => finish(null);
    window.addEventListener("memo:hear", onSimulated);
    voice.set({ listening: true, interim: "" });
    if (silent() || !RecognitionCtor) return; // 仍等待示範面板輸入或逾時
    try {
      rec = new RecognitionCtor();
      rec.lang = "zh-TW";
      rec.interimResults = true;
      rec.continuous = false;
      rec.onresult = (e) => {
        const r = e.results[e.resultIndex];
        const text = r?.[0]?.transcript ?? "";
        if (r?.isFinal) finish(text.trim() || null);
        else voice.set({ interim: text });
      };
      rec.onerror = (e) => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed") voice.set({ mic: "denied" });
      };
      // 沒聽到聲音時瀏覽器會自己停，時間還沒到就再開一次
      rec.onend = () => {
        if (done || voice.get().mic === "denied") return;
        setTimeout(() => {
          if (!done) try { rec?.start(); } catch { /* 已經在聽 */ }
        }, 300);
      };
      rec.start();
    } catch {
      voice.set({ mic: "unsupported" });
    }
  });
}
export const simulateHear = (text: string) => window.dispatchEvent(new CustomEvent("memo:hear", { detail: text }));
