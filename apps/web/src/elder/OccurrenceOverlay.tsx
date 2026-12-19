import { activityLink, activityPath, parseDeparture, parsePhoto, parseReminder, parseWater, type OccurrenceView } from "@memo/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../lib/api.ts";
import { listen, say, takeVoice, voice } from "../lib/voice.ts";
import { OCCURRENCE_KEY, useOccurrence } from "./hooks.ts";
import { MemoFace, VoiceState } from "./MemoFace.tsx";

type Intent = "done" | "later" | "unsure" | "ack" | "companion" | "shown";
const BUTTONS: Record<"eat" | "drink" | "photo" | "go" | "know" | "info", { intent: Intent; label: string; tone: string }[]> = {
  eat: [{ intent: "done", label: "吃了", tone: "yes" }, { intent: "later", label: "等一下", tone: "plain" }, { intent: "unsure", label: "不確定", tone: "plain" }],
  drink: [{ intent: "done", label: "喝了", tone: "yes" }, { intent: "later", label: "等一下", tone: "plain" }, { intent: "unsure", label: "現在不想喝", tone: "plain" }],
  photo: [{ intent: "done", label: "好，拍一張", tone: "yes" }, { intent: "later", label: "等一下", tone: "plain" }, { intent: "unsure", label: "不要拍", tone: "plain" }],
  go: [{ intent: "ack", label: "好，出門", tone: "yes" }, { intent: "companion", label: "請家人陪我", tone: "plain" }, { intent: "unsure", label: "我不太想去", tone: "plain" }],
  know: [{ intent: "done", label: "知道了", tone: "yes" }, { intent: "companion", label: "請家人陪我", tone: "plain" }, { intent: "later", label: "等一下再說", tone: "plain" }],
  info: [{ intent: "shown", label: "知道了", tone: "yes" }],
};
const kindOf = (o: OccurrenceView) => (!o.needsResponse ? "info" : o.kind === "departure" ? "go" : o.kind === "water" ? "drink" : o.kind === "photo_ask" ? "photo" : o.kind === "medication" || o.kind === "meal" ? "eat" : "know");

function parse(o: OccurrenceView, text: string): Intent | null {
  if (kindOf(o) === "go" || o.kind === "visit") {
    const d = parseDeparture(text);
    if (d === "companion") return "companion";
    if (kindOf(o) === "go") return d === "unknown" ? null : d;
  }
  const r = o.kind === "water" ? parseWater(text) : o.kind === "photo_ask" ? parsePhoto(text) : parseReminder(text);
  return r === "unknown" ? null : r;
}

async function chime() {
  if (localStorage.getItem("memo.speech") === "silent") return;
  try {
    const a = new AudioContext();
    for (const [i, f] of [659, 880].entries()) {
      const o = a.createOscillator(), g = a.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.2, a.currentTime + i * 0.28);
      g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + i * 0.28 + 0.6);
      o.connect(g).connect(a.destination);
      o.start(a.currentTime + i * 0.28);
      o.stop(a.currentTime + i * 0.28 + 0.6);
    }
    await new Promise((r) => setTimeout(r, 900));
    await a.close();
  } catch { /* 還不能出聲就略過鈴聲，畫面照樣跳出 */ }
}

export function OccurrenceOverlay() {
  const { data } = useOccurrence();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [shown, setShown] = useState<OccurrenceView | null>(null);
  const [reply, setReply] = useState("");
  const [heard, setHeard] = useState("");
  const answering = useRef(false);
  const v = voice.use();

  // 後端推來新的提醒就跳出；後端判定逾時則說明並收起
  useEffect(() => {
    if (data && data.id !== shown?.id && !answering.current) {
      setReply("");
      setHeard("");
      setShown(data);
    } else if (!data && shown && !answering.current) {
      if (!shown.needsResponse) return setShown(null);
      answering.current = true;
      // 這兩種沒回應不會通知家人，所以不能說「請家人關心」
      const text = shown.kind === "photo_ask" ? "好，這次先不拍。" : shown.kind === "water" ? "沒關係，口渴的時候記得喝一點。" : "我先請家人關心您一下。";
      setReply(text);
      void say(text, "overlay").then(() => setTimeout(finish, 2500));
    }
  }, [data, shown]);

  function finish() {
    answering.current = false;
    setShown(null);
    void qc.invalidateQueries({ queryKey: OCCURRENCE_KEY });
  }

  async function answer(o: OccurrenceView, intent: Intent, transcript: string, via: "voice" | "button" | "system", go?: string) {
    if (answering.current) return;
    answering.current = true;
    let text = "";
    try {
      text = (await api<{ say: string }>(`/elder/occurrences/${o.id}/respond`, { body: { intent, transcript, via } })).say;
    } catch {
      text = "現在沒有網路，我晚點再記下來。您可以先打電話給家人。";
    }
    if (text) {
      setReply(text);
      await say(text, "overlay");
      await new Promise((r) => setTimeout(r, 900));
    }
    finish();
    if (o.kind === "departure" && intent === "ack") void navigate("/elder/go");
    if (o.kind === "photo_ask" && intent === "done") void navigate("/elder/photo", { state: { activity: o.lines[0]?.value ?? "" } });
    if (go) void navigate(go);
  }
  const answerRef = useRef(answer);
  answerRef.current = answer;

  useEffect(() => {
    if (!shown) return;
    const o = shown;
    let alive = true;
    const release = takeVoice();
    void (async () => {
      await chime();
      for (let round = 0; alive && !answering.current; round++) {
        // 拍照只問一次，之後安靜等，不打擾正在做的活動
        if (round === 0 || o.kind !== "photo_ask") await say(round % 3 === 0 ? o.speech : "我在等您回答。", "overlay");
        if (!alive || answering.current) return;
        if (!o.needsResponse) {
          // 有「去看看」按鈕時多留一點時間讓長者按
          await new Promise((r) => setTimeout(r, o.kind === "event_soon" && activityLink(o.title) ? 15_000 : 4000));
          if (alive) await answerRef.current(o, "shown", "", "system");
          return;
        }
        const t = await listen("overlay", 15_000);
        if (!alive || answering.current) return;
        if (t === null) continue;
        setHeard(t);
        const intent = parse(o, t);
        if (intent) return void (await answerRef.current(o, intent, t, "voice"));
        await say("不好意思，我沒有聽清楚。", "overlay");
      }
    })();
    return () => {
      alive = false;
      release();
    };
  }, [shown?.id]);

  if (!shown) return null;
  const link = shown.kind === "event_soon" ? activityLink(shown.title) : null;
  return (
    <div className={`overlay overlay-${shown.kind}`} role="alertdialog" aria-modal="true" aria-labelledby="occ-title" data-testid="occurrence">
      <div className="overlay-memo"><MemoFace /><VoiceState />{(v.interim || heard) && <p className="heard">您說：「{v.interim || heard}」</p>}</div>
      <div className="overlay-main">
        <h1 id="occ-title">{shown.kind === "departure" && <span>該出門囉！</span>}<span>{shown.title}</span></h1>
        {reply ? <p className="overlay-reply" role="status">{reply}</p> : (
          <>
            <dl className="facts">{shown.lines.map((l) => <div key={l.label}><dt>{l.label}</dt><dd>{l.value}</dd></div>)}</dl>
            <div className="overlay-buttons">
              {BUTTONS[kindOf(shown)].map((b) => <button key={b.intent} className={`btn btn-xl btn-${b.tone}`} onClick={() => void answer(shown, b.intent, "", "button")}>{b.label}</button>)}
              {link && <button className="btn btn-xl btn-plain" onClick={() => void answer(shown, "shown", "", "button", activityPath(link))}>{link.label}</button>}
            </div>
            {shown.needsResponse && <p className="overlay-hint">直接說就可以，不用按。</p>}
          </>
        )}
      </div>
    </div>
  );
}
