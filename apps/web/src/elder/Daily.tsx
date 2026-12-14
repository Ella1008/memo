import { addDays, CONSENT_LABEL, longDate, MOOD_FACE, MOOD_LABEL, MOODS, spokenTime, twDate, twTime, twWeekday, WEEKDAYS } from "@memo/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarHeart, ChevronLeft, ChevronRight, MessageSquareText, Phone, Pill, Stethoscope, UtensilsCrossed, Volume2, BellRing } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api, clearCached, message } from "../lib/api.ts";
import { useNow } from "../lib/clock.ts";
import type { CalEvent, TodayReminder } from "../lib/types.ts";
import { say, stopPageVoice } from "../lib/voice.ts";
import { useContacts, useMe } from "./hooks.ts";
import { useMaterials } from "./Memory.tsx";
import { MemoFace } from "./MemoFace.tsx";
import { Page } from "./Shell.tsx";

/* ---------- 今日提醒 ---------- */
const STATUS: Record<string, string> = { done: "完成了", later: "等一下再提醒", unsure: "請家人確認", companion: "家人陪同", no_response: "沒有回應", pending: "現在", queued: "快到了" };
const KIND_ICON: Record<string, typeof Pill> = { medication: Pill, meal: UtensilsCrossed, visit: Stethoscope, other: BellRing };
export function RemindersPage() {
  const { data } = useQuery({ queryKey: ["today", "reminders", "calendar"], queryFn: () => api<TodayReminder[]>("/elder/reminders/today") });
  const t = useNow(30_000);
  const next = data?.find((r) => !r.status && new Date(r.at) > t);
  const read = () => void say(data?.length ? data.map((r) => `${spokenTime(twTime(new Date(r.at)))}，${r.title}${r.status === "done" ? "，完成了" : ""}`).join("。") : "今天沒有提醒。");
  useEffect(() => stopPageVoice, []);
  return (
    <Page title="今日提醒" side={<button className="btn btn-lg btn-yes" onClick={read}><Volume2 aria-hidden />念給我聽</button>}>
      <p className="note">時間到了，我會自己叫您，不用一直記著。</p>
      <ul className="rows">
        {data?.map((r) => {
          const Icon = KIND_ICON[r.kind] ?? BellRing;
          return <li key={r.key} ref={r === next ? (el) => el?.scrollIntoView({ block: "center" }) : undefined} className={r === next ? "next" : r.status === "done" ? "done" : ""}><Icon aria-hidden /><b>{spokenTime(twTime(new Date(r.at)))}</b><span>{r.title}<small>{r.kind === "visit" ? "" : r.detail.replace(/^\S+　?/, "")}</small></span><em>{r.status ? STATUS[r.status] : r === next ? "下一個" : ""}</em></li>;
        })}
        {data?.length === 0 && <li className="empty">今天沒有提醒。</li>}
      </ul>
    </Page>
  );
}

/* ---------- 行事曆 ---------- */
export function CalendarPage() {
  const today = twDate(useNow(60_000));
  const [month, setMonth] = useState(today.slice(0, 7));
  const [picked, setPicked] = useState(today);
  const { data } = useQuery({ queryKey: ["calendar", month], queryFn: () => api<CalEvent[]>(`/elder/calendar?month=${month}`) });
  const first = `${month}-01`;
  const next = addDays(`${month}-28`, 7).slice(0, 7);
  const days = Array.from({ length: 42 }, (_, i) => addDays(first, i - twWeekday(first))).filter((d, i) => i < 35 || d < `${next}-01`);
  const move = (n: number) => { const m = n > 0 ? next : addDays(first, -1).slice(0, 7); setMonth(m); setPicked(m === today.slice(0, 7) ? today : `${m}-01`); };
  const on = (d: string) => data?.filter((e) => e.date === d) ?? [];
  const todo = data?.filter((e) => e.date >= today && e.date !== picked) ?? [];
  const read = () => void say(`今天是${longDate(today)}。${on(today).length ? on(today).map((e) => `${e.time ? spokenTime(e.time) : "今天"}，${e.title}`).join("。") : "今天沒有安排行程。"}`);
  useEffect(() => stopPageVoice, []);
  return (
    <Page title={`${Number(month.slice(5))}月`} className="cal" side={<div className="row"><button className="btn btn-plain btn-lg" onClick={() => move(-1)}><ChevronLeft aria-hidden />上個月</button><button className="btn btn-plain btn-lg" onClick={() => move(1)}>下個月<ChevronRight aria-hidden /></button><button className="btn btn-yes btn-lg" onClick={read}><Volume2 aria-hidden />念今天的事</button></div>}>
      <div className="cal-grid" role="group" aria-label={`${month} 月曆`}>
        {WEEKDAYS.map((w) => <b key={w}>{w}</b>)}
        {days.map((d) => <button key={d} className={`${d === today ? "today" : ""} ${d.startsWith(month) ? "" : "dim"} ${on(d).length ? "has" : ""}`} aria-pressed={d === picked} aria-label={`${longDate(d)}${on(d).length ? `，有 ${on(d).length} 件事` : ""}`} onClick={() => setPicked(d)}>{Number(d.slice(8))}</button>)}
      </div>
      <div className="cal-side" tabIndex={0} role="region" aria-label="行程">
        <h2>{picked === today ? "今天" : longDate(picked)}</h2>
        <ul className="rows compact">{on(picked).map((e) => <EventRow key={e.id} e={e} />)}{on(picked).length === 0 && <li className="empty">沒有安排</li>}</ul>
        <h2>這個月還要做的事</h2>
        <ul className="rows compact">{todo.map((e) => <EventRow key={e.id} e={e} date />)}{todo.length === 0 && <li className="empty">這個月沒有別的事了</li>}</ul>
      </div>
    </Page>
  );
}
const EventRow = ({ e, date }: { e: CalEvent; date?: boolean }) => (
  <li><b>{date ? `${Number(e.date.slice(5, 7))}/${Number(e.date.slice(8))}` : e.time ? spokenTime(e.time) : "整天"}</b><span>{e.title}<small>{[date && e.time && spokenTime(e.time), e.place ?? e.visit?.hospital, !date && e.visit?.bring.length && `帶${e.visit.bring.join("、")}`, !date && e.note].filter(Boolean).join("　")}</small></span></li>
);

/* ---------- 我的家人 ---------- */
export function FamilyPage() {
  const { data } = useContacts();
  const photos = useMaterials().data?.filter((m) => m.category === "family" && m.media === "photo") ?? [];
  const tel = (p: string) => p.replace(/[^\d+]/g, "");
  return (
    <Page title="我的家人">
      <div className="people">
        {data?.map((c) => (
          <article key={c.id} className="person"><span className="avatar" aria-hidden>{c.relation.slice(0, 1)}</span><h2>{c.relation}<small>{c.name}</small></h2>
            {c.phone && <><a className="btn btn-xl btn-yes" href={`tel:${tel(c.phone)}`}><Phone aria-hidden />打電話</a><a className="btn btn-lg btn-plain" href={`sms:${tel(c.phone)}`}><MessageSquareText aria-hidden />傳簡訊</a></>}</article>
        ))}
        {data?.length === 0 && <p className="empty">還沒有家人的資料。</p>}
        {photos[0] && <Link to="/elder/memory/family" className="family-photo"><img src={`/api/files/${photos[0].fileId}`} alt={photos[0].title} /><span>看家人的照片</span></Link>}
      </div>
    </Page>
  );
}

/* ---------- 心情 ---------- */
export function MoodPage() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<{ reply: string; activity: string; activityLabel: string; provider: string } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { void say("您現在心情怎麼樣？"); return stopPageVoice; }, []);
  const pick = async (mood: string) => {
    setBusy(true);
    setError("");
    try {
      const x = await api<NonNullable<typeof r>>("/elder/moods", { body: { mood, note: "" } });
      setR(x);
      void say(x.reply);
    } catch (e) { setError(message(e)); }
    setBusy(false);
  };
  if (r) return (
    <Page title="心情紀錄"><div className="center-memo"><MemoFace /><p className="big-line" data-testid="mood-reply">{r.reply}</p>{r.provider === "mock" && <span className="tag">AI 模擬回覆</span>}
      <div className="row"><button className="btn btn-xl btn-yes" onClick={() => void navigate(`/elder/${r.activity}`)}>{r.activityLabel}</button><Link className="btn btn-xl btn-plain" to="/elder">先不用</Link></div></div></Page>
  );
  return (
    <Page title="您現在心情怎麼樣？">
      {busy ? <div className="center-memo"><MemoFace mood="thinking" /><p className="big-line">我記下來了</p></div> : <div className="moods">{MOODS.map((m) => <button key={m} className="mood" onClick={() => void pick(m)}><span aria-hidden>{MOOD_FACE[m]}</span>{MOOD_LABEL[m]}</button>)}</div>}
      {error && <p className="note warn" role="alert">{error}</p>}
    </Page>
  );
}

/* ---------- 設定：隱私由長者自己決定 ---------- */
export function SettingsPage() {
  const qc = useQueryClient();
  const me = useMe();
  const { data } = useQuery({ queryKey: ["consents"], queryFn: () => api<{ scope: keyof typeof CONSENT_LABEL; granted: boolean }[]>("/elder/consents") });
  const [note, setNote] = useState("");
  const set = async (scope: string, granted: boolean) => {
    try {
      await api("/elder/consents", { body: { scope, granted } });
      void say(granted ? "好，我記下您同意了。" : "好，已經關掉了。");
    } catch (e) { setNote(message(e)); }
    void qc.invalidateQueries({ queryKey: ["consents"] });
  };
  const logout = async () => {
    await api("/auth/elder/logout", { method: "POST" }).catch(() => {});
    clearCached();
    localStorage.removeItem("memo.config");
    qc.clear();
    location.assign("/elder");
  };
  return (
    <Page title="我的隱私，我決定" side={<button className="btn btn-plain btn-lg" onClick={() => void logout()}>登出{me.data?.nickname}</button>}>
      <ul className="consents">
        {data?.map(({ scope, granted }) => (
          <li key={scope}><div><b>{CONSENT_LABEL[scope].title}</b><p>{CONSENT_LABEL[scope].body}</p></div>
            <div className="row" role="group" aria-label={CONSENT_LABEL[scope].title}><button className="btn btn-lg btn-choice" aria-pressed={granted} onClick={() => void set(scope, true)}>可以</button><button className="btn btn-lg btn-choice" aria-pressed={!granted} onClick={() => void set(scope, false)}>不要</button></div></li>
        ))}
      </ul>
      <div className="row"><button className="btn btn-lg btn-plain" onClick={() => void api<{ deleted: number }>("/elder/locations", { method: "DELETE" }).then(() => { setNote("走過的路線都刪掉了。"); void say("走過的路線都刪掉了。"); }, (e) => setNote(message(e)))}><CalendarHeart aria-hidden />刪掉我走過的路線</button><p className="note" role="status">{note}</p></div>
    </Page>
  );
}
