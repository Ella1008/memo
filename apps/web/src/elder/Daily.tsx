import { CONSENT_LABEL, MOOD_FACE, MOOD_LABEL, MOODS, spokenTime, twTime } from "@memo/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarHeart, MessageSquareText, Phone, Pill, Stethoscope, UtensilsCrossed, Volume2, BellRing } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api, clearCached, message } from "../lib/api.ts";
import { useNow } from "../lib/clock.ts";
import type { TodayReminder } from "../lib/types.ts";
import { say, stopPageVoice } from "../lib/voice.ts";
import { useContacts, useMe } from "./hooks.ts";
import { useMaterials } from "./Memory.tsx";
import { MemoFace } from "./MemoFace.tsx";
import { Page } from "./Shell.tsx";

/* ---------- 今日提醒 ---------- */
const STATUS: Record<string, string> = { skipped: "不參加", done: "完成了", later: "等一下再提醒", unsure: "請家人確認", companion: "家人陪同", no_response: "沒有回應", pending: "現在", queued: "快到了" };
const KIND_ICON: Record<string, typeof Pill> = { medication: Pill, meal: UtensilsCrossed, visit: Stethoscope, other: BellRing, event_soon: CalendarHeart };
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
