import { addDays, twDate } from "@memo/shared";
import { FlaskConical, X } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, message } from "../lib/api.ts";
import { now } from "../lib/clock.ts";
import { simWalk } from "../lib/geo.ts";
import { simulateHear, voice } from "../lib/voice.ts";

const JUMPS: [string, string, number?][] = [["早餐與回診提醒", "06:59", 55], ["備藥提醒", "07:49", 55], ["吃藥提醒", "07:59", 55], ["該出門了", "09:29", 55], ["下午的活動", "14:20", 0], ["每日報告", "19:59", 55]];

/** 只在示範模式出現，放在長者畫面之外。讓一個人也能走完所有跟時間、聲音、位置有關的流程 */
export function DemoPanel() {
  const qc = useQueryClient();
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
  const jump = (time: string, second = 0, date = twDate(now())) => run(() => api("/dev/clock", { body: { date, time, second } }), `時間跳到 ${time}`);
  if (!open) return <button className="demo-open" onClick={() => setOpen(true)}><FlaskConical aria-hidden size={18} />示範工具</button>;
  return (
    <aside className="demo" aria-label="示範工具">
      <header><b>示範工具</b><button aria-label="收起示範工具" onClick={() => setOpen(false)}><X size={20} /></button></header>
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) simulateHear(text.trim()); setText(""); }}>
        <label>模擬長者說話{v.listening ? "（米莫正在聽）" : "（現在沒有在聽）"}<input value={text} onChange={(e) => setText(e.target.value)} placeholder="例如：吃了、帶我去看醫生" /></label><button disabled={!v.listening}>說</button>
      </form>
      <p>時間快轉</p>
      <div>{JUMPS.map(([label, time, s]) => <button key={label} onClick={() => void jump(time, s)}>{label}</button>)}<button onClick={() => void jump("06:59", 55, addDays(twDate(now()), 1))}>隔天早上 7 點</button><button onClick={() => void run(() => api("/dev/clock", { body: { reset: true } }), "回到現在時間")}>回到現在</button></div>
      <p>機器人與地圖</p>
      <div><button onClick={() => void run(() => api("/dev/battery", { body: { level: 20 } }), "電量設為 20%")}>電量剩 20%</button><button aria-pressed={walk.offRoute} onClick={() => simWalk.set({ offRoute: !walk.offRoute })}>走錯路</button><button aria-pressed={walk.paused} onClick={() => simWalk.set({ paused: !walk.paused })}>停下腳步</button><button aria-pressed={walk.speed > 9} onClick={() => simWalk.set({ speed: walk.speed > 9 ? 9 : 60 })}>走快一點</button>
        <button onClick={() => void run(() => api("/dev/maps", { body: { down: true } }), "地圖服務已中斷")}>地圖故障</button><button onClick={() => void run(() => api("/dev/maps", { body: { down: false } }), "地圖服務已恢復")}>地圖恢復</button></div>
      <p role="status" className="demo-note">{note}</p>
    </aside>
  );
}
