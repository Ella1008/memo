import { Delete, KeyRound, ScanFace } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, message } from "../lib/api.ts";
import { CameraError, openCamera } from "../lib/camera.ts";
import { useConfig } from "../lib/config.ts";
import { setUnlocked } from "../lib/unlock.ts";
import { say, stopPageVoice } from "../lib/voice.ts";
import { camera } from "./hooks.ts";
import { MemoFace } from "./MemoFace.tsx";

const DEVICE_KEY = "memo.device";

export function ElderLogin() {
  const { data: config } = useConfig();
  const qc = useQueryClient();
  const [device, setDevice] = useState(() => localStorage.getItem(DEVICE_KEY) ?? config?.demo?.deviceCode ?? "");
  const [mode, setMode] = useState<"choose" | "pin" | "face">("choose");
  const done = async () => {
    localStorage.setItem(DEVICE_KEY, device);
    await qc.invalidateQueries({ queryKey: ["config"] });
    setUnlocked();
  };
  if (!device) return <Pairing onDone={(d) => { localStorage.setItem(DEVICE_KEY, d); setDevice(d); }} />;
  return (
    <div className="stage login">
      <div className="login-memo">
        <MemoFace mood="idle" />
        <h1>您好，我是米莫</h1>
        <p>{mode === "pin" ? "請按您的密碼" : mode === "face" ? "請看著鏡頭" : "讓我認識您一下"}</p>
      </div>
      <div className="login-panel">
        {mode === "choose" && (
          <>
            {config?.demo && <button className="btn btn-xl btn-yes" onClick={() => setMode("face")}><ScanFace aria-hidden />看著我登入<span className="tag">示範</span></button>}
            <button className="btn btn-xl btn-plain" onClick={() => setMode("pin")}><KeyRound aria-hidden />輸入密碼</button>
          </>
        )}
        {mode === "pin" && <PinPad device={device} demoPin={config?.demo?.pin} onDone={done} onBack={() => setMode("choose")} />}
        {mode === "face" && <FaceDemo device={device} onDone={done} onPin={() => setMode("pin")} />}
      </div>
    </div>
  );
}

function Pairing({ onDone }: { onDone: (code: string) => void }) {
  const [code, setCode] = useState("");
  return (
    <form className="stage login" onSubmit={(e) => { e.preventDefault(); if (code.trim()) onDone(code.trim()); }}>
      <div className="login-memo"><MemoFace mood="idle" /><h1>第一次見面</h1><p>請家人輸入後台的裝置碼</p></div>
      <div className="login-panel">
        <label className="big-field">裝置碼<input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" /></label>
        <button className="btn btn-xl btn-yes">完成設定</button>
      </div>
    </form>
  );
}

function PinPad({ device, demoPin, onDone, onBack }: { device: string; demoPin?: string; onDone: () => Promise<void>; onBack: () => void }) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (value: string) => {
    setBusy(true);
    setError("");
    try {
      await api("/auth/pin", { body: { deviceCode: device, pin: value } });
      await onDone();
    } catch (e) {
      setError(message(e));
      void say(message(e));
      setPin("");
      setBusy(false);
    }
  };
  const press = (d: string) => !busy && pin.length < 6 && setPin(pin + d);
  return (
    <div className="pin">
      <p className="pin-dots" role="img" aria-label={`已經按了 ${pin.length} 個數字`}>{Array.from({ length: Math.max(4, pin.length) }, (_, i) => <i key={i} className={i < pin.length ? "on" : ""} />)}</p>
      <p className="form-error" role="alert">{error || (demoPin ? `示範密碼是 ${demoPin}` : " ")}</p>
      <div className="pin-keys">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => <button key={d} className="btn btn-key" onClick={() => press(d)}>{d}</button>)}
        <button className="btn btn-key btn-key-text" onClick={() => setPin(pin.slice(0, -1))} aria-label="刪掉一個"><Delete aria-hidden /></button>
        <button className="btn btn-key" onClick={() => press("0")}>0</button>
        <button className="btn btn-key btn-key-text btn-yes" disabled={pin.length < 4 || busy} onClick={() => void submit(pin)}>好了</button>
      </div>
      <button className="btn btn-link" onClick={onBack}>回上一頁</button>
    </div>
  );
}

/** 示範流程：開鏡頭讓長者看到自己，但沒有做任何臉部比對 */
function FaceDemo({ device, onDone, onPin }: { device: string; onDone: () => Promise<void>; onPin: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [tries, setTries] = useState(0);
  const [state, setState] = useState<"opening" | "looking" | "failed">("opening");
  const [error, setError] = useState({ title: "", fix: "" });
  useEffect(() => {
    let alive = true;
    let stream: MediaStream | null = null;
    setState("opening");
    void (async () => {
      try {
        stream = await openCamera();
        if (!alive) return stream.getTracks().forEach((t) => t.stop());
        camera.set({ on: true });
        setState("looking");
        if (video.current) video.current.srcObject = stream;
        await new Promise((r) => setTimeout(r, 2200));
        if (!alive) return;
        await api("/auth/face-demo", { body: { deviceCode: device } });
        if (alive) await onDone();
      } catch (e) {
        if (!alive) return;
        const title = e instanceof CameraError ? e.say : e instanceof ApiError ? e.message : "現在連不上，等一下再試。";
        setError({ title, fix: e instanceof CameraError ? e.message : "" });
        setState("failed");
        void say(`${title}沒關係，可以按密碼。`);
      }
    })();
    return () => {
      alive = false;
      stream?.getTracks().forEach((t) => t.stop());
      camera.set({ on: false });
      stopPageVoice();
    };
  }, [tries]);
  return (
    <div className="facecam">
      {state !== "failed" && <video ref={video} autoPlay muted playsInline aria-label="鏡頭畫面" />}
      <p role="status">{state === "opening" ? "正在打開鏡頭，請按「允許」" : state === "looking" ? "正在看您…" : error.title}</p>
      {state === "failed" && error.fix && <p className="camera-fix">{error.fix}</p>}
      <p className="small">示範模式：只展示流程，不會辨識或儲存臉部。</p>
      {state === "failed" && <button className="btn btn-xl btn-yes" onClick={() => setTries(tries + 1)}>再試一次</button>}
      <button className="btn btn-xl btn-plain" onClick={onPin}>改用密碼</button>
    </div>
  );
}
