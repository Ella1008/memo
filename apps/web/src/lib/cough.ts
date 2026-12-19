/**
 * 聊天時聽咳嗽聲。模型（YAMNet）在瀏覽器裡跑，聲音不存檔、不上傳，只把「咳了一次」告訴後端。
 * 用公開錄音（ESC-50）試過：40 段咳嗽抓到 33 段；打噴嚏 10 段有 2 段、笑聲和喝東西各 10 段有 1 段會誤判。
 * 模型分不出是不是嗆到，所以連續咳嗽時由米莫開口問。
 */
import { createStore } from "./store.ts";
import { voice } from "./voice.ts";

const RATE = 16_000, WINDOW = 15_600; // YAMNet 一次看 0.975 秒
const STEP_MS = 480;
const COUGH = 42, SNEEZE = 44, LAUGHS = [13, 14, 15, 16];
const THRESHOLD = 0.4;
/** 太安靜就不用算，省電 */
const QUIET = 0.004;

export const coughEar = createStore({ on: false });

/** 手機、平板的瀏覽器一次只讓一個功能用麥克風；搶走的話米莫會聽不到長者說話 */
const micIsExclusive = () => /Android|iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

type Score = (samples: Float32Array) => Promise<boolean>;
let loading: Promise<Score> | null = null;
async function load(): Promise<Score> {
  const [tf, { loadGraphModel }, wasm, plain, simd, threaded] = await Promise.all([
    import("@tensorflow/tfjs-core"), import("@tensorflow/tfjs-converter"), import("@tensorflow/tfjs-backend-wasm"),
    import("@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm.wasm?url"), import("@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm-simd.wasm?url"),
    import("@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm-threaded-simd.wasm?url"),
  ]);
  wasm.setWasmPaths({ "tfjs-backend-wasm.wasm": plain.default, "tfjs-backend-wasm-simd.wasm": simd.default, "tfjs-backend-wasm-threaded-simd.wasm": threaded.default });
  await tf.setBackend("wasm");
  await tf.ready();
  const model = await loadGraphModel("/models/yamnet/model.json");
  return async (samples) => {
    const out = tf.tidy(() => {
      const r = model.predict(tf.tensor1d(samples));
      return (Array.isArray(r) ? r : [r as import("@tensorflow/tfjs-core").Tensor]).find((t) => t.shape.at(-1) === 521)!;
    });
    const s = await out.data();
    out.dispose();
    const c = s[COUGH]!;
    return c >= THRESHOLD && c > s[SNEEZE]! && LAUGHS.every((i) => c > s[i]!);
  };
}

/** 開始聽；每聽到一次咳嗽就呼叫 onCough。回傳停止的函式 */
export function hearCoughs(onCough: () => void): () => void {
  let stopped = false;
  let cleanup = () => {};
  const simulated = () => onCough();
  window.addEventListener("memo:cough", simulated);
  if (localStorage.getItem("memo.speech") === "silent" || micIsExclusive() || !navigator.mediaDevices?.getUserMedia) return () => window.removeEventListener("memo:cough", simulated);
  void (async () => {
    try {
      const isCough = await (loading ??= load());
      if (stopped) return;
      // 降噪會把咳嗽聲當雜音濾掉，所以關掉
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } });
      const ctx = new AudioContext({ sampleRate: RATE });
      const ear = ctx.createAnalyser();
      ear.fftSize = 16_384;
      ctx.createMediaStreamSource(stream).connect(ear);
      const buf = new Float32Array(ear.fftSize);
      let busy = false, coughing = false, deafUntil = performance.now() + 1000;
      const timer = setInterval(() => {
        // 米莫自己在說話時不聽，說完再等一個視窗，免得聽到自己
        if (voice.get().speaking) deafUntil = performance.now() + 1100;
        if (busy || performance.now() < deafUntil) return;
        ear.getFloatTimeDomainData(buf);
        const x = buf.slice(-WINDOW);
        if (Math.sqrt(x.reduce((n, v) => n + v * v, 0) / x.length) < QUIET) { coughing = false; return; }
        busy = true;
        isCough(x).then((yes) => {
          if (yes && !coughing && !stopped) onCough(); // 連著的幾個視窗算同一次
          coughing = yes;
        }, () => {}).finally(() => { busy = false; });
      }, STEP_MS);
      cleanup = () => { clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); void ctx.close(); coughEar.set({ on: false }); };
      if (stopped) return cleanup();
      coughEar.set({ on: true });
    } catch {
      loading = null; // 模型載不到或沒有麥克風：聊天照常，只是不算咳嗽
    }
  })();
  return () => { stopped = true; window.removeEventListener("memo:cough", simulated); cleanup(); };
}
export const simulateCough = () => window.dispatchEvent(new Event("memo:cough"));
