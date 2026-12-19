import { needsHelp, parseNav, spokenTime, twDate, twTime } from "@memo/shared";
import { BellRing, CalendarDays, Camera, ClipboardList, Footprints, Images, MessageCircle, Mic, Music, Settings, Smile, Users } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useNow } from "../lib/clock.ts";
import { listen, say, voice } from "../lib/voice.ts";
import { useMe, usePlans } from "./hooks.ts";
import { MemoFace, VoiceState } from "./MemoFace.tsx";

const TILES = [
  { to: "chat", label: "陪我聊天", icon: MessageCircle, tone: "green" },
  { to: "memory", label: "回憶時光", icon: Images, tone: "brown" },
  { to: "songs", label: "聽聽老歌", icon: Music, tone: "plum" },
  { to: "reminders", label: "今日提醒", icon: BellRing, tone: "blue" },
  { to: "family", label: "我的家人", icon: Users, tone: "ochre" },
  { to: "mood", label: "心情紀錄", icon: Smile, tone: "rose" },
];
const SMALL = [
  { to: "today", label: "今日摘要", icon: ClipboardList },
  { to: "calendar", label: "行事曆", icon: CalendarDays },
  { to: "photo", label: "拍照記錄", icon: Camera },
  { to: "go", label: "帶我出門", icon: Footprints },
];

/** 首頁說一句話就能到想去的地方；聽不出要做什麼就當成聊天 */
export function routeFor(text: string): string {
  const q = encodeURIComponent(text);
  if (needsHelp(text) || /(救命|幫我|幫忙|119)/.test(text) || parseNav(text) === "lost") return "/elder/help";
  if (/(摘要|今天做了|今天過得)/.test(text)) return "/elder/today";
  if (/(認知|趨勢)/.test(text)) return "/elder/trend";
  if (/(行事曆|行程|有什麼事|幾號)/.test(text)) return "/elder/calendar";
  if (/(怎麼去|帶我|帶路|回家|出門|我要去|我想去|去找|看醫生)/.test(text)) return `/elder/go?ask=${q}`;
  if (/(歌|音樂|唱)/.test(text)) return `/elder/songs?ask=${q}`;
  if (/(相簿|我拍的|拍過的)/.test(text)) return "/elder/album";
  if (/(拍照|照相|拍一張)/.test(text)) return "/elder/photo";
  if (/(照片|以前|回憶)/.test(text)) return "/elder/memory";
  if (/(吃藥|提醒)/.test(text)) return "/elder/reminders";
  if (/(家人|女兒|兒子|打電話)/.test(text)) return "/elder/family";
  if (/心情/.test(text)) return "/elder/mood";
  return `/elder/chat?say=${q}`;
}

export function ElderHome() {
  const me = useMe();
  const plans = usePlans();
  const t = useNow(30_000);
  const v = voice.use();
  const navigate = useNavigate();
  const [missed, setMissed] = useState(false);
  const hour = Number(twTime(t).slice(0, 2));
  const hello = hour < 5 ? "夜深了" : hour < 11 ? "早安" : hour < 14 ? "午安" : hour < 18 ? "下午好" : "晚安";
  const next = plans.data?.find((p) => !p.past && p.time);

  const talk = async () => {
    setMissed(false);
    await say("請說。");
    const text = await listen();
    if (text) void navigate(routeFor(text));
    else setMissed(true);
  };
  return (
    <div className="home">
      <section className="home-memo" aria-label="米莫">
        <MemoFace />
        <p className="home-hello">{hello}，{me.data?.nickname ?? "您好"}</p>
        <p className="home-next" key={twDate(t)}>{next ? <>{spokenTime(next.time!)}<br />{next.title}</> : plans.isSuccess && "今天沒有要出門"}</p>
        <button className="btn btn-talk" onClick={() => void talk()} disabled={v.listening}><Mic aria-hidden />{v.listening ? "請說…" : "跟米莫說話"}</button>
        {missed ? <p className="voice-state">我沒聽到，再按一次試試</p> : <VoiceState />}
      </section>
      <nav className="home-tiles" aria-label="功能">
        {TILES.map(({ to, label, icon: Icon, tone }) => <Link key={to} to={to} className={`tile tone-${tone}`}><Icon aria-hidden /><span>{label}</span></Link>)}
      </nav>
      <nav className="home-small" aria-label="更多功能">
        {SMALL.map(({ to, label, icon: Icon }) => <Link key={to} to={to} className="tile-small"><Icon aria-hidden /><span>{label}</span></Link>)}
        <Link to="settings" className="tile-small tile-set"><Settings aria-hidden /><span>設定</span></Link>
      </nav>
    </div>
  );
}
