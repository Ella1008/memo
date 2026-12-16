import { parseYesNo } from "@memo/shared";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, Images } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { api, message } from "../lib/api.ts";
import { say } from "../lib/voice.ts";
import { camera, usePrompt } from "./hooks.ts";
import { MemoFace, VoiceState } from "./MemoFace.tsx";
import { Page } from "./Shell.tsx";

type Step = "ask" | "shoot" | "review" | "activity" | "feeling" | "done" | "declined" | "failed";
const PROMPT: Record<Step, string> = {
  ask: "我可以幫您拍一張照片嗎？", shoot: "好，看著鏡頭。三，二，一。", review: "拍好了。這張可以嗎？",
  activity: "您剛剛在做什麼呢？", feeling: "今天身體覺得怎麼樣？", done: "好，我記下來了，放進您的相簿。", declined: "好，那我們不拍。", failed: "鏡頭現在打不開，等一下再試。",
};
const QUICK = { activity: ["在休息", "看電視", "吃東西", "散步", "整理東西"], feeling: ["很好", "還可以", "有點累", "有點痛", "不太舒服"] };

export function PhotoPage() {
  const [step, setStep] = useState<Step>("ask");
  const [shot, setShot] = useState<{ blob: Blob; url: string } | null>(null);
  const [activity, setActivity] = useState("");
  const [feeling, setFeeling] = useState("");
  const [error, setError] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const qc = useQueryClient();

  // 鏡頭只在長者答應之後、拍照的那幾秒開著
  useEffect(() => {
    if (step !== "shoot") return;
    let stream: MediaStream | null = null;
    let alive = true;
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 } } });
        if (!alive) return stream.getTracks().forEach((t) => t.stop());
        camera.set({ on: true });
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        await say(PROMPT.shoot);
        if (!alive) return;
        const c = document.createElement("canvas");
        c.width = v.videoWidth;
        c.height = v.videoHeight;
        c.getContext("2d")!.drawImage(v, 0, 0);
        const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.9));
        if (!alive || !blob) return;
        setShot({ blob, url: URL.createObjectURL(blob) });
        setStep("review");
      } catch {
        if (alive) setStep("failed");
      }
    })();
    return () => {
      alive = false;
      stream?.getTracks().forEach((t) => t.stop());
      camera.set({ on: false });
    };
  }, [step]);
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url); }, [shot]);

  const save = async (feel: string) => {
    setFeeling(feel);
    setStep("done");
    try {
      const form = new FormData();
      form.append("file", shot!.blob, "photo.jpg");
      const p = await api<{ id: string }>("/elder/photos", { form });
      await api("/elder/health", { body: { activity, feeling: feel, photoId: p.id } });
      void qc.invalidateQueries({ queryKey: ["album"] });
    } catch (e) { setError(`照片沒有存成功：${message(e)}`); }
  };
  const answer = (t: string) => {
    if (step === "activity") { setActivity(t); setStep("feeling"); }
    else if (step === "feeling") void save(t);
  };
  usePrompt(step === "shoot" ? null : step, PROMPT[step], step === "ask" || step === "review" || step === "activity" || step === "feeling" ? (t) => {
    if (step === "activity" || step === "feeling") return answer(t);
    const a = parseYesNo(t);
    if (a === "unknown") return false;
    if (step === "ask") setStep(a === "yes" ? "shoot" : "declined");
    else setStep(a === "yes" ? "activity" : "ask");
  } : undefined);

  return (
    <Page title="拍照記錄" className="photo">
      {step === "shoot" && <div className="photo-cam"><video ref={video} muted playsInline aria-label="鏡頭畫面" /><p><Camera aria-hidden />鏡頭開著，正在拍照</p></div>}
      {step === "review" && shot && <div className="photo-cam"><img src={shot.url} alt="剛剛拍的照片" /></div>}
      {step !== "shoot" && (
        <div className="center-memo">
          {step !== "review" && <MemoFace />}
          <p className="big-line">{PROMPT[step]}</p>
          {step === "ask" && <div className="row"><button className="btn btn-xl btn-yes" onClick={() => setStep("shoot")}>好，拍吧</button><button className="btn btn-xl btn-plain" onClick={() => setStep("declined")}>不要拍</button></div>}
          {step === "ask" && <Link className="btn btn-lg btn-link" to="/elder/album"><Images aria-hidden />看以前拍的照片</Link>}
          {step === "review" && <div className="row"><button className="btn btn-xl btn-yes" onClick={() => setStep("activity")}>可以</button><button className="btn btn-xl btn-plain" onClick={() => setStep("ask")}>重拍</button><button className="btn btn-xl btn-plain" onClick={() => setStep("declined")}>不要留</button></div>}
          {(step === "activity" || step === "feeling") && <><div className="row wrap">{QUICK[step].map((q) => <button key={q} className="btn btn-lg btn-plain" onClick={() => answer(q)}>{q}</button>)}<button className="btn btn-lg btn-link" onClick={() => answer("")}>不想說</button></div></>}
          {(step === "done" || step === "declined" || step === "failed") && <>{step === "done" && feeling && /(痛|不舒服|暈|喘)/.test(feeling) && <Link className="btn btn-xl btn-danger" to="/elder/help">要找家人幫忙嗎？</Link>}{step === "done" && !error && <Link className="btn btn-xl btn-plain" to="/elder/album"><Images aria-hidden />看我的相簿</Link>}<Link className="btn btn-xl btn-yes" to="/elder">回首頁</Link></>}
          {error && <p className="note warn" role="alert">{error}</p>}
          <VoiceState />
        </div>
      )}
    </Page>
  );
}
