import { LANGUAGES, parseChoke } from "@memo/shared";
import { CircleStop, Keyboard, Pause, Play, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { api, message } from "../lib/api.ts";
import { coughEar, hearCoughs } from "../lib/cough.ts";
import { lastSpeechMs, listen, overlayActive, say, setListenLanguage, stopPageVoice, voice, voiceFree } from "../lib/voice.ts";
import { useMe } from "./hooks.ts";
import { MemoFace, VoiceState } from "./MemoFace.tsx";
import { Page } from "./Shell.tsx";

type Language = (typeof LANGUAGES)[number];
interface Reply { say: string; provider: "claude" | "gemini" | "mock"; degraded: boolean; offerHelp: boolean }

/** 20 秒內咳了 3 次，就問是不是嗆到；問過後隔 2 分鐘才會再問 */
const CHOKE = { coughs: 3, within: 20_000, again: 120_000 };
const CHOKE_QUESTION = "我聽到您一直咳，是嗆到了嗎？";

export function ChatPage() {
  const me = useMe();
  const v = voice.use();
  const [params] = useSearchParams();
  const [chat, setChat] = useState<{ id: string; provider: string } | null>(null);
  const [paused, setPaused] = useState(false);
  const [ended, setEnded] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);
  const [memo, setMemo] = useState("");
  const [mine, setMine] = useState("");
  const [help, setHelp] = useState(false);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [choke, setChoke] = useState(false);
  const ear = coughEar.use();
  // 迴圈用的狀態要即時讀到最新值
  const live = useRef({ id: "", paused: false, run: 0 });
  const first = useRef(params.get("say"));
  const cough = useRef({ stop: () => {}, times: [] as number[], askedAt: -Infinity, asking: false });

  const report = (body: { coughs?: number; choke?: "yes" | "no_answer" }) => {
    const { id } = live.current;
    if (id) void api(`/elder/chats/${id}/cough`, { body }).catch(() => {});
  };
  const onCough = () => {
    const c = cough.current, t = performance.now();
    report({ coughs: 1 });
    c.times = [...c.times.filter((x) => t - x < CHOKE.within), t];
    if (c.times.length < CHOKE.coughs || t - c.askedAt < CHOKE.again) return;
    c.askedAt = t;
    c.times = [];
    c.asking = true;
    setChoke(true);
    stopPageVoice(); // 讓聊天迴圈馬上換成問這一句
  };
  const answerChoke = async (a: "yes" | "no" | "no_answer") => {
    if (!cough.current.asking) return;
    cough.current.asking = false;
    setChoke(false);
    if (a !== "no") report({ choke: a });
    const text = a === "no" ? "好，沒有嗆到就好。"
      : a === "yes" ? "先不要吃東西、喝水，坐直，慢慢咳出來。喘不過氣的話，馬上按「我要幫忙」。我也跟家人說一聲。"
      : "我沒有聽到您回答，先請家人關心您一下。不舒服的話，請按「我要幫忙」。";
    if (a !== "no") setHelp(true);
    setMemo(text);
    await say(text);
  };
  const askChoke = async () => {
    setMemo(CHOKE_QUESTION);
    for (let i = 0; i < 2 && cough.current.asking; i++) {
      await say(CHOKE_QUESTION);
      const t = cough.current.asking ? await listen("page", 10_000) : null;
      const a = t ? parseChoke(t) : "unknown";
      if (a !== "unknown") return answerChoke(a);
    }
    await answerChoke("no_answer");
  };

  const send = async (text: string, speechMs?: number) => {
    const { id } = live.current;
    setMine(text);
    setThinking(true);
    setError("");
    try {
      const r = await api<Reply>(`/elder/chats/${id}/messages`, { body: { text, speechMs } });
      if (live.current.id !== id) return;
      setThinking(false);
      setMemo(r.say);
      setHelp(r.offerHelp);
      setChat((c) => c && { ...c, provider: r.provider });
      await say(r.say);
    } catch (e) {
      setThinking(false);
      setError(message(e));
      setMemo("我剛剛沒聽清楚，再跟我說一次好嗎？");
      await say("我剛剛沒聽清楚，再跟我說一次好嗎？");
    }
  };
  const loop = async () => {
    const run = ++live.current.run;
    const active = () => live.current.run === run && !live.current.paused && !!live.current.id;
    while (active()) {
      if (overlayActive()) await voiceFree();
      if (cough.current.asking) { await askChoke(); continue; }
      const t = await listen("page", 25_000);
      if (!active()) return;
      if (t) await send(t, lastSpeechMs());
      else if (voice.get().mic !== "ok") return setTyping(true);
      else await new Promise((r) => setTimeout(r, 400));
    }
  };
  const start = async (language: Language) => {
    setListenLanguage(language);
    setEnded(null);
    setMine("");
    setHelp(false);
    try {
      const c = await api<{ id: string; say: string; provider: string; hearCough: boolean }>("/elder/chats", { body: { language } });
      live.current = { id: c.id, paused: false, run: live.current.run };
      setPaused(false);
      cough.current.stop();
      cough.current = { stop: c.hearCough ? hearCoughs(onCough) : () => {}, times: [], askedAt: -Infinity, asking: false };
      setChoke(false);
      setChat(c);
      setMemo(c.say);
      const opening = first.current;
      first.current = null;
      if (opening) await send(opening);
      else await say(c.say);
      void loop();
    } catch (e) { setError(message(e)); }
  };
  const end = async () => {
    const { id } = live.current;
    live.current.id = "";
    cough.current.stop();
    cough.current.asking = false;
    stopPageVoice();
    if (!id) return;
    try {
      const { summarized } = await api<{ summarized: boolean }>(`/elder/chats/${id}/end`, { method: "POST" });
      setEnded(summarized ? "我把聊天的重點寫給家人了。" : "剛剛說的話不會留下來，也不會給別人看。");
    } catch { setEnded("謝謝您陪我聊天。"); }
    setChat(null);
    void say("謝謝您陪我聊天。");
  };
  useEffect(() => {
    // 從首頁帶著一句話進來時，直接用國語開始
    if (first.current) void start("國語");
    return () => {
      const { id } = live.current;
      live.current = { id: "", paused: false, run: live.current.run + 1 };
      cough.current.stop();
      cough.current.asking = false;
      stopPageVoice();
      if (id) void api(`/elder/chats/${id}/end`, { method: "POST" }).catch(() => {});
    };
  }, []);

  if (!chat) {
    return (
      <Page title="陪我聊天">
        <div className="center-memo">
          <MemoFace mood="idle" />
          <p className="big-line">{ended ?? "您想用什麼話聊天？"}</p>
          {error && <p className="note warn" role="alert">{error}</p>}
          <div className="row">
            {ended ? <><button className="btn btn-xl btn-yes" onClick={() => void start("國語")}><RefreshCw aria-hidden />再聊一次</button><Link className="btn btn-xl btn-plain" to="/elder">先這樣</Link></>
              : LANGUAGES.map((l) => <button key={l} className={`btn btn-xl ${me.data?.languages[0] === l || (!me.data && l === "國語") ? "btn-yes" : "btn-plain"}`} onClick={() => void start(l)}>{l}</button>)}
          </div>
          {!ended && <p className="small">台語和客語還在學，我會用國語說話，盡量聽懂您。</p>}
        </div>
      </Page>
    );
  }
  const mood = thinking ? "thinking" : undefined;
  return (
    <div className="chat">
      <section className="chat-memo"><MemoFace mood={mood} /><VoiceState mood={mood} />{chat.provider === "mock" && <span className="tag">AI 模擬回覆</span>}{ear.on && <span className="tag">也在聽咳嗽聲</span>}</section>
      <section className="captions" aria-live="polite">
        <p className="caption-memo">{memo}</p>
        {(v.interim || mine) && <p className="caption-me"><small>您說</small>{v.interim || mine}</p>}
        {error && <p className="note warn">{error}</p>}
        {choke && <div className="chat-help"><p>是嗆到了嗎？</p><button className="btn btn-lg btn-danger" onClick={() => void answerChoke("yes")}>對，嗆到了</button><button className="btn btn-lg btn-plain" onClick={() => void answerChoke("no")}>沒有嗆到</button></div>}
        {help && !choke && <div className="chat-help"><p>要不要我幫您找家人？</p><Link className="btn btn-lg btn-danger" to="/elder/help">好，找家人</Link><button className="btn btn-lg btn-plain" onClick={() => setHelp(false)}>不用</button></div>}
        {typing && (
          <form className="chat-type" onSubmit={(e) => { e.preventDefault(); const t = draft.trim(); if (!t || thinking) return; setDraft(""); void send(t); }}>
            <input aria-label="打字給米莫" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="在這裡打字" /><button className="btn btn-lg btn-yes">送出</button>
          </form>
        )}
      </section>
      <footer className="chat-foot">
        <button className="btn btn-lg btn-plain" onClick={() => { const p = !paused; live.current.paused = p; setPaused(p); if (p) stopPageVoice(); else void loop(); }}>{paused ? <Play aria-hidden /> : <Pause aria-hidden />}{paused ? "繼續聊" : "先暫停"}</button>
        <button className="btn btn-lg btn-plain" onClick={() => void end().then(() => start("國語"))}><RefreshCw aria-hidden />重新開始</button>
        <button className="btn btn-lg btn-plain" aria-pressed={typing} onClick={() => setTyping(!typing)}><Keyboard aria-hidden />用打字的</button>
        <button className="btn btn-lg btn-yes" onClick={() => void end()}><CircleStop aria-hidden />聊完了</button>
      </footer>
    </div>
  );
}
