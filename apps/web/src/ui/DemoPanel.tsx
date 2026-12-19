import { addDays, twDate } from "@memo/shared";
import { FlaskConical, X } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { api, message } from "../lib/api.ts";
import { now } from "../lib/clock.ts";
import { simulateCough } from "../lib/cough.ts";
import { simWalk } from "../lib/geo.ts";
import type { Trip } from "../lib/types.ts";
import { simulateHear, voice } from "../lib/voice.ts";

/** 王奶奶 2026 年 12 月到 2027 年 3 月的展示行事曆：跳到那天、提醒跳出前 5 秒 */
const DATES: [string, string, string][] = [
  ["12/16 唱歌班", "2026-12-16", "14:29"], ["12/22 冬至搓湯圓", "2026-12-22", "09:54"], ["12/24 平安夜聚會", "2026-12-24", "18:24"],
  ["12/25 聖誕同樂會", "2026-12-25", "09:54"], ["12/31 跨年回憶", "2026-12-31", "18:54"], ["1/1 元旦", "2027-01-01", "09:54"],
  ["1/13 回診前一晚", "2027-01-13", "18:59"], ["1/14 回診前 2 小時", "2027-01-14", "07:59"], ["2/5 除夕", "2027-02-05", "09:54"],
  ["3/16 學生時代相簿", "2027-03-16", "09:54"], ["3/17 唱歌班", "2027-03-17", "14:29"],
];
/** 模擬帶路：從臺北醫學大學（吳興街250號）走到北醫附醫。座標是示範用的大約位置，路線由模擬地圖產生 */
const TMU = { lat: 25.02628, lng: 121.56163 };
const TMUH = { name: "北醫附醫", address: "110臺北市信義區雙和里吳興街252號", lat: 25.02713, lng: 121.56223 };
const JUMPS: [string, string][] = [["早上的活動", "09:54"], ["下午的活動", "14:54"], ["活動中問拍照", "10:09"], ["每日報告", "19:59"]];
const minuteBefore = (hhmm: string) => {
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  const t = (h * 60 + m + 1439) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

/** 只在示範模式出現，放在長者畫面之外。讓一個人也能走完所有跟時間、聲音、位置有關的流程 */
export function DemoPanel() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  // 讓舞台縮小讓位，示範工具不會蓋住長者畫面
  useLayoutEffect(() => {
    const d = document.documentElement.dataset;
    d.demo = open ? "open" : "closed";
    return () => { delete d.demo; };
  }, [open]);
  const v = voice.use();
  const walk = simWalk.use();
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); setNote(ok); await qc.invalidateQueries(); } catch (e) { setNote(message(e)); }
  };
  const jump = (time: string, second = 0, date = twDate(now())) => run(() => api("/dev/clock", { body: { date, time, second } }), `時間跳到 ${date.slice(5).replace("-", "/")} ${time}`);
  const day = async (date: string, time: string) => { await jump(time, 55, date); void navigate("/elder/calendar"); };
  /** 找今天下一個要出門的行程，跳到出發前 5 秒 */
  const leave = async () => {
    try {
      const plans = await api<{ title: string; departTime: string | null; past: boolean }[]>("/elder/travel/today");
      const p = plans.find((x) => x.departTime && !x.past);
      if (!p) return setNote("今天沒有要出門的行程。可以先選「3/17 唱歌班」。");
      await jump(minuteBefore(p.departTime!), 55);
    } catch (e) { setNote(message(e)); }
  };
  const sampleDay = () => run(async () => {
    await api("/dev/clock", { body: { date: twDate(now()), time: "15:00", second: 0 } });
    await api("/dev/sample-day", { method: "POST" });
    void navigate("/elder/today");
  }, "已填入示範的一天（虛構），時間跳到 15:00");
  const tmuWalk = () => run(async () => {
    const trip = await api<Trip>("/elder/trips", { body: { target: { kind: "search", ...TMUH } } });
    const started = await api<Trip>(`/elder/trips/${trip.id}/start`, { body: { position: TMU } });
    localStorage.setItem(`memo.cache.trip.${started.id}`, JSON.stringify(started));
    void navigate(`/elder/nav/${started.id}`);
  }, "從臺北醫學大學出發，模擬走到北醫附醫");
  if (!open) return <button className="demo-open" onClick={() => setOpen(true)}><FlaskConical aria-hidden size={18} />示範工具</button>;
  return (
    <aside className="demo" aria-label="示範工具">
      <header><b>示範工具</b><button aria-label="收起示範工具" onClick={() => setOpen(false)}><X size={20} /></button></header>
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) simulateHear(text.trim()); setText(""); }}>
        <label>模擬長者說話{v.listening ? "（米莫正在聽）" : "（現在沒有在聽）"}<input value={text} onChange={(e) => setText(e.target.value)} placeholder="例如：吃了、帶我去看醫生" /></label><button disabled={!v.listening}>說</button>
      </form>
      <p>今日摘要與咳嗽</p>
      <div><button onClick={() => void sampleDay()}>示範今日摘要</button><button onClick={simulateCough}>模擬咳嗽一聲</button></div>
      <small>「示範今日摘要」會填入虛構的一天，並替王奶奶打開「把聊天重點給家人看」。咳嗽要在聊天時按，連按 3 次米莫會問是不是嗆到。</small>
      <p>選日期（王奶奶 2026 年 12 月到 2027 年 3 月的行事曆）</p>
      <div>{DATES.map(([label, date, time]) => <button key={label} onClick={() => void day(date, time)}>{label}</button>)}</div>
      <p>時間快轉（同一天）</p>
      <div>{JUMPS.map(([label, time]) => <button key={label} onClick={() => void jump(time, 55)}>{label}</button>)}<button onClick={() => void leave()}>該出門了</button><button onClick={() => void jump("06:59", 55, addDays(twDate(now()), 1))}>隔天早上 7 點</button><button onClick={() => void run(() => api("/dev/clock", { body: { reset: true } }), "回到現在時間")}>回到現在</button></div>
      <small>提醒只在米莫畫面開著時跳出（頁面內提醒），不是手機背景推播。</small>
      <p>機器人與地圖</p>
      <div><button onClick={() => void tmuWalk()}>北醫大走到北醫附醫</button><button onClick={() => void run(() => api("/dev/battery", { body: { level: 20 } }), "電量設為 20%")}>電量剩 20%</button><button aria-pressed={walk.offRoute} onClick={() => simWalk.set({ offRoute: !walk.offRoute })}>走錯路</button><button aria-pressed={walk.paused} onClick={() => simWalk.set({ paused: !walk.paused })}>停下腳步</button><button aria-pressed={walk.speed > 9} onClick={() => simWalk.set({ speed: walk.speed > 9 ? 9 : 60 })}>走快一點</button>
        <button onClick={() => void run(() => api("/dev/maps", { body: { down: true } }), "地圖服務已中斷")}>地圖故障</button><button onClick={() => void run(() => api("/dev/maps", { body: { down: false } }), "地圖服務已恢復")}>地圖恢復</button></div>
      <p role="status" className="demo-note">{note}</p>
    </aside>
  );
}
