/**
 * 語音管理：同一時間只有一個人說話、一個人聽。
 * 全螢幕提醒可以「接手」語音，期間一般頁面的說與聽會等它結束。
 * 播報用瀏覽器內建的 Web Speech API（國語 zh-TW）。
 * 辨識預設也用瀏覽器內建；主機開了 Whisper（設定 ASR_PROVIDER=whisper）時改成錄一句話送後端轉文字，
 * 可以聽國語以外的語言，失敗時自動退回瀏覽器內建。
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
  onspeechstart?: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}
const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
const RecognitionCtor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
/** 自動測試用：不真的發聲與收音，其他流程完全相同 */
const silent = () => localStorage.getItem("memo.speech") === "silent";

/** 主機設定（useConfig 會存一份在 localStorage）說要用 Whisper，而且這台瀏覽器能錄音 */
let whisperBroken = false;
const canRecord = () => typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
function whisperOn() {
  if (whisperBroken || !canRecord()) return false;
  try {
    return (JSON.parse(localStorage.getItem("memo.config") ?? "null") as { providers?: { asr?: string } } | null)?.providers?.asr === "whisper";
  } catch {
    return false;
  }
}
/** 聊天時選的語言，Whisper 用它來決定怎麼聽 */
let listenLanguage = "國語";
export const setListenLanguage = (language: string) => (listenLanguage = language);
/** 上一句話說了多久（毫秒）。量不到（打字、示範面板）時是 undefined */
let spokenMs: number | undefined;
export const lastSpeechMs = () => spokenMs;

export const voice = createStore({
  speaking: false,
  listening: false,
  interim: "",
  lastSaid: "",
  /** denied：沒有麥克風權限；unsupported：瀏覽器不支援 */
  mic: (RecognitionCtor || whisperOn() ? "ok" : "unsupported") as "ok" | "denied" | "unsupported",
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
  spokenMs = undefined;
  return new Promise((resolve) => {
    let done = false;
    let rec: Recognition | null = null;
    let cleanup = () => {};
    let speechAt = 0;
    const finish = (text: string | null, ms?: number) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      window.removeEventListener("memo:hear", onSimulated);
      stopListening = null;
      rec?.abort();
      cleanup();
      spokenMs = text && ms && ms > 0 ? Math.round(ms) : undefined;
      voice.set({ listening: false, interim: "" });
      resolve(text);
    };
    const onSimulated = (e: Event) => finish((e as CustomEvent<string>).detail);
    let timer = setTimeout(() => finish(null), timeoutMs);
    stopListening = () => finish(null);
    window.addEventListener("memo:hear", onSimulated);
    voice.set({ listening: true, interim: "" });
    if (silent()) return; // 仍等待示範面板輸入或逾時
    if (whisperOn()) {
      recordOneSentence({
        isDone: () => done,
        onCleanup: (fn) => (cleanup = fn),
        // 開始說話後就不再用「沒聽到」的時間限制，改成一句話最長 30 秒加上轉文字的時間
        onSpeech: () => { clearTimeout(timer); timer = setTimeout(() => finish(null), 45_000); },
        onText: finish,
        onFail: () => { whisperBroken = true; finish(null); },
      });
      return;
    }
    if (!RecognitionCtor) return;
    try {
      rec = new RecognitionCtor();
      rec.lang = "zh-TW";
      rec.interimResults = true;
      rec.continuous = false;
      rec.onspeechstart = () => (speechAt ||= performance.now());
      rec.onresult = (e) => {
        const r = e.results[e.resultIndex];
        const text = r?.[0]?.transcript ?? "";
        speechAt ||= performance.now();
        if (r?.isFinal) finish(text.trim() || null, performance.now() - speechAt);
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

/** 錄一句話：音量超過背景噪音才算開始說話，停頓 1.2 秒或說滿 30 秒就結束，送後端轉文字 */
function recordOneSentence(h: {
  isDone: () => boolean;
  onCleanup: (fn: () => void) => void;
  onSpeech: () => void;
  onText: (text: string | null, ms?: number) => void;
  onFail: () => void;
}) {
  const PAUSE_MS = 1200, MAX_MS = 30_000;
  void (async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      if ((e as Error).name === "NotAllowedError") voice.set({ mic: "denied" });
      return h.onFail();
    }
    if (h.isDone()) return stream.getTracks().forEach((t) => t.stop());
    voice.set({ mic: "ok" });
    const audioCtx = new AudioContext();
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    audioCtx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const rec = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    let poll = 0;
    const stopAll = () => {
      clearInterval(poll);
      if (rec.state !== "inactive") rec.stop();
      stream.getTracks().forEach((t) => t.stop());
      void audioCtx.close().catch(() => {});
    };
    h.onCleanup(stopAll);
    rec.start(250);
    const began = performance.now();
    let floor = 0.01, speechAt = 0, lastLoud = 0;
    poll = window.setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const rms = Math.sqrt(sum / buf.length);
      const now = performance.now();
      // 前半秒量背景噪音
      if (now - began < 500) { floor = Math.max(floor, rms); return; }
      const loud = rms > Math.max(0.015, floor * 2.5);
      if (loud) {
        lastLoud = now;
        if (!speechAt) { speechAt = now; h.onSpeech(); voice.set({ interim: "（正在聽…）" }); }
      }
      if (speechAt && (now - lastLoud > PAUSE_MS || now - speechAt > MAX_MS)) {
        clearInterval(poll);
        const ms = lastLoud - speechAt;
        rec.onstop = () => void upload(new Blob(chunks, { type: rec.mimeType || "audio/webm" }), ms);
        rec.stop();
        stream.getTracks().forEach((t) => t.stop());
      }
    }, 100);
  })();

  async function upload(audio: Blob, ms: number) {
    if (h.isDone()) return;
    voice.set({ interim: "（聽寫中…）" });
    const form = new FormData();
    form.append("audio", audio, "speech.webm");
    try {
      const r = await fetch(`/api/elder/transcribe?language=${encodeURIComponent(listenLanguage)}`, { method: "POST", body: form });
      // 主機沒開服務或壞掉：這次先回沒聽到，之後改用瀏覽器內建辨識
      if (r.status === 409 || r.status >= 500 && r.status !== 502) return h.onFail();
      if (!r.ok) return h.onText(null);
      const { text } = (await r.json()) as { text: string };
      h.onText(text.trim() || null, ms);
    } catch {
      h.onText(null);
    }
  }
}
