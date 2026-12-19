import { CHANNEL_LABEL, longDate, MOOD_FACE, MOOD_LABEL, SOS_LABEL, twDate, twTime } from "@memo/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { api, message } from "../lib/api.ts";
import { useNow } from "../lib/clock.ts";
import { useConfig } from "../lib/config.ts";
import { MapView } from "../ui/MapView.tsx";
import { Empty, EmptyItem, Linked, Section, Simulated, useSubmit } from "./ui.tsx";

export const when = (iso: string) => `${Number(twDate(new Date(iso)).slice(5, 7))}/${Number(twDate(new Date(iso)).slice(8))} ${twTime(new Date(iso))}`;
const OCC: Record<string, string> = { queued: "等待中", pending: "等待回應", done: "已回應", later: "延後", unsure: "有疑慮", companion: "請家人陪", no_response: "未回應" };

interface Overview {
  device: { battery: number; dock: string } | null;
  mood: { mood: keyof typeof MOOD_FACE; createdAt: string } | null;
  mapsSpentUsd: number; mapsBudgetUsd: number;
  trip: { destinationName: string; startedAt: string } | null;
  today: { id: string; title: string; time: string | null; placeId: string | null; address: string | null }[];
  reminders: { id: string; title: string; status: string; scheduledFor: string; transcript: string }[];
  deviceLogs: { id: string; message: string; createdAt: string }[];
}
export function TodayPage() {
  const { data } = useQuery({ queryKey: ["overview", "reminders", "calendar", "device", "trips", "moods", "places"], queryFn: () => api<Overview>("/family/overview") });
  const { data: config } = useConfig();
  const t = useNow(60_000);
  if (!data) return <Empty>載入中…</Empty>;
  const dock: Record<string, string> = { undocked: "使用中", returning: "回充電座中", charging: "充電中", failed: "回充失敗" };
  return (
    <>
      <h1>{longDate(twDate(t))}</h1>
      {data.trip && <p className="callout">正在出門：往{data.trip.destinationName}（{when(data.trip.startedAt)} 出發）　<Link to="/family/trips">看出門紀錄</Link></p>}
      <dl className="facts-row">
        <div><dt>米莫電量</dt><dd>{data.device ? `${data.device.battery}%` : "—"}<small>{data.device && dock[data.device.dock]}</small></dd></div>
        <div><dt>最近心情</dt><dd>{data.mood ? `${MOOD_FACE[data.mood.mood]} ${MOOD_LABEL[data.mood.mood]}` : "還沒有紀錄"}<small>{data.mood && when(data.mood.createdAt)}</small></dd></div>
        <div><dt>今天的地圖費用</dt><dd>US${data.mapsSpentUsd.toFixed(2)}<small>上限 US${data.mapsBudgetUsd.toFixed(2)}（估計）</small></dd></div>
      </dl>
      <div className="columns">
        <Section title="今天的行程" action={<Link to="/family/calendar">編輯行事曆</Link>}>
          <ul className="list">{data.today.map((e) => <li key={e.id}><b>{e.time ?? "整天"}</b><span>{e.title}</span>{!e.placeId && !e.address && <small>沒有地點，不會提醒出門</small>}</li>)}{!data.today.length && <EmptyItem>今天沒有行程。</EmptyItem>}</ul>
        </Section>
        <Section title="提醒與回應">
          <ul className="list">{data.reminders.map((r) => <li key={r.id} className={r.status === "no_response" || r.status === "unsure" ? "attention" : ""}><b>{twTime(new Date(r.scheduledFor))}</b><span>{r.title}{r.transcript && <small>「{r.transcript}」</small>}</span><em>{OCC[r.status]}</em></li>)}{!data.reminders.length && <EmptyItem>今天還沒有提醒過。</EmptyItem>}</ul>
        </Section>
        <Section title="米莫的狀態" action={<Simulated on={config?.providers.robot === "mock"} label="機器人為模擬" />}>
          <ul className="list">{data.deviceLogs.map((l) => <li key={l.id}><b>{when(l.createdAt)}</b><span>{l.message}</span></li>)}{!data.deviceLogs.length && <EmptyItem>還沒有充電紀錄。</EmptyItem>}</ul>
        </Section>
      </div>
    </>
  );
}

interface Note { id: string; title: string; body: string; severity: string; recipient: string; channel: keyof typeof CHANNEL_LABEL; status: string; simulated: boolean; error: string | null; createdAt: string; refId: string | null; refType: string }
export function NotificationsPage() {
  const { data } = useQuery({ queryKey: ["notifications"], queryFn: () => api<Note[]>("/family/notifications") });
  const sos = useQuery({ queryKey: ["sos"], queryFn: () => api<{ id: string; kind: keyof typeof SOS_LABEL; detail: string; createdAt: string }[]>("/family/sos") });
  return (
    <>
      <h1>通知與求助</h1>
      <Section title="求助紀錄"><ul className="list">{sos.data?.map((s) => <li key={s.id} className="attention"><b>{when(s.createdAt)}</b><span>{SOS_LABEL[s.kind]}<small className="pre"><Linked text={s.detail} /></small></span></li>)}{sos.data?.length === 0 && <EmptyItem>沒有求助紀錄。</EmptyItem>}</ul></Section>
      <Section title="送出的通知">
        <div className="table-wrap" tabIndex={0} role="region" aria-label="送出的通知"><table><thead><tr><th>時間</th><th>內容</th><th>收件人</th><th>方式</th><th>狀態</th></tr></thead>
          <tbody>{data?.map((n) => <tr key={n.id} className={`sev-${n.severity}`}><td>{when(n.createdAt)}</td><td><b>{n.title}</b><small><Linked text={n.body} /></small></td><td>{n.recipient}</td><td>{CHANNEL_LABEL[n.channel]} <Simulated on={n.simulated} /></td><td>{n.status === "sent" ? "已送出" : n.status === "sending" ? "送出中" : `失敗：${n.error}`}</td></tr>)}</tbody></table></div>
        {data?.length === 0 && <Empty>還沒有通知。</Empty>}
      </Section>
    </>
  );
}

interface TripRow { id: string; destinationName: string; status: string; startedAt: string; logs: { type: string; detail: string; at: string }[] }
interface Live { allowed: boolean; trip: { destinationName: string; destination?: { lat: number; lng: number } | null; path?: { lat: number; lng: number }[] } | null; position: { lat: number; lng: number; at: string } | null }
export function TripsPage() {
  const { data } = useQuery({ queryKey: ["trips"], queryFn: () => api<TripRow[]>("/family/trips") });
  const live = useQuery({ queryKey: ["live", "trips", "consents"], queryFn: () => api<Live>("/family/live") });
  const { data: config } = useConfig();
  const l = live.data;
  return (
    <>
      <h1>出門紀錄</h1>
      <Section title="現在的位置">
        {l && !l.allowed && <p>長者還沒有同意分享即時位置，所以這裡看不到。長者可以在米莫的「設定」裡自己決定。<br />長者按「我迷路了」時，仍然會把當下的位置傳給您。</p>}
        {l?.allowed && !l.trip && <Empty>現在沒有在帶路。位置只在帶路期間取得。</Empty>}
        {l?.allowed && l.trip && (l.position
          ? <><p>往{l.trip.destinationName}，{when(l.position.at)} 更新</p><div className="map-box"><MapView browserKey={config?.mapsBrowserKey ?? null} label="長者目前位置" path={l.trip.path ?? []} markers={[...(l.trip.destination ? [{ ...l.trip.destination, kind: "dest" as const, label: l.trip.destinationName }] : []), { ...l.position, kind: "me" as const, label: "現在" }]} /></div></>
          : <Empty>往{l.trip.destinationName}，還沒有收到位置。</Empty>)}
      </Section>
      <Section title="最近的出門">
        {data?.map((t) => <article key={t.id} className="trip"><h3>{t.destinationName}<small>{when(t.startedAt)}　{t.status === "navigating" ? "帶路中" : t.status === "arrived" ? "已抵達" : "中途停止"}</small></h3><ol>{t.logs.map((x, i) => <li key={i} className={x.type === "lost" ? "attention" : ""}><b>{twTime(new Date(x.at))}</b>{x.detail}</li>)}</ol></article>)}
        {data?.length === 0 && <Empty>還沒有出門紀錄。</Empty>}
      </Section>
    </>
  );
}

interface Overview { text: string; provider: "claude" | "gemini" | "mock"; status: string[]; did: string[]; attention: string[] }
interface Report { date: string; sections: { title: string; items: string[] }[]; overview: Overview | null; chats: string[] | null; text: string; createdAt: string; preview: boolean }

/** 每日報告最上面：一段短文，加上「要留意」「今天狀況」「做了什麼」三欄 */
function DayOverview({ o, chats }: { o: Overview; chats: string[] | null }) {
  const col = (title: string, items: string[], empty: string, warn = false) => (
    <div><h3>{title}</h3>{items.length ? <ul>{items.map((i) => <li key={i} className={warn ? "attention" : ""}>{i}</li>)}</ul> : <p className="muted">{empty}</p>}</div>
  );
  return (
    <section className="overview" aria-label="今日摘要">
      <h3>今日摘要 <Simulated on={o.provider === "mock"} label="規則整理" /></h3>
      <p className="overview-text">{o.text}</p>
      <div className="overview-cols">
        {col("要留意", o.attention, "沒有需要特別留意的事", true)}
        {col("今天狀況", o.status, "沒有心情或健康紀錄")}
        {col("做了什麼", o.did, "沒有活動紀錄")}
      </div>
      {col("聊天重點", chats ?? [], chats ? "今天沒有聊天重點" : "長者沒有同意把聊天重點給家人看")}
    </section>
  );
}
export function ReportsPage() {
  const today = twDate(useNow(60_000));
  const [date, setDate] = useState(today);
  const { data: config } = useConfig();
  const [note, setNote] = useState("");
  const { data, error, refetch } = useQuery({ queryKey: ["reports", date], queryFn: () => api<Report>(`/family/reports/${date}`), retry: false });
  const refresh = useSubmit(async () => { await api(`/family/reports/${date}/refresh`, { method: "POST" }); await refetch(); });
  const send = async (channel: "email" | "line") => {
    try {
      const r = await api<{ simulated: boolean }>(`/family/reports/${date}/send`, { body: { channel } });
      setNote(`${channel === "email" ? "Email" : "LINE"} 已送出${r.simulated ? "（模擬，沒有真的寄出）" : "，結果可以在「通知與求助」看到"}`);
    } catch (e) { setNote(message(e)); }
  };
  return (
    <>
      <h1>每日報告</h1>
      <div className="toolbar"><input type="date" aria-label="日期" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} /><button onClick={() => void refresh.submit()} disabled={refresh.busy}>重新整理</button>
        <button disabled={!data} onClick={() => void navigator.clipboard.writeText(data!.text).then(() => setNote("已複製"), () => setNote("瀏覽器不允許複製，請手動選取文字"))}>複製文字</button>
        <button disabled={!data} onClick={() => void send("line")}>傳 LINE <Simulated on={config?.providers.line === "mock"} /></button><button disabled={!data} onClick={() => void send("email")}>寄 Email <Simulated on={config?.providers.email === "mock"} /></button></div>
      {note && <p role="status" className="callout">{note}</p>}
      {error && <p className="error" role="alert">{message(error)}</p>}
      {data && <article className="report"><header><h2>{longDate(data.date)}</h2><p>{data.preview ? "今天還沒結束，以下是到目前為止的紀錄。正式報告晚上 8 點產生，摘要會由 AI 依紀錄重寫。" : `${when(data.createdAt)} 產生`}</p></header>
        {data.overview && <DayOverview o={data.overview} chats={data.chats} />}
        <dl>{data.sections.map((s) => <div key={s.title}><dt>{s.title}</dt><dd>{s.items.map((i, n) => <p key={n} className={/未回應|不確定|迷路/.test(i) ? "attention" : i === "沒有紀錄" ? "muted" : ""}>{i}</p>)}</dd></div>)}</dl></article>}
    </>
  );
}

interface Interactions { since: string; counts: { chats: number; turns: number }; activity: { type: string; n: number }[]; moods: { id: string; mood: keyof typeof MOOD_FACE; reply: string; createdAt: string }[]; topSongs: { title: string; plays: number }[]; summaryAllowed: boolean; summaries: { id: string; summary: string; provider: string; createdAt: string }[] }
export function InteractionsPage() {
  const { data } = useQuery({ queryKey: ["interactions", "chats", "moods", "songs", "consents"], queryFn: () => api<Interactions>("/family/interactions") });
  if (!data) return <Empty>載入中…</Empty>;
  const n = (t: string) => data.activity.find((a) => a.type === t)?.n ?? 0;
  return (
    <>
      <h1>互動報告</h1><p className="muted">最近 14 天（{data.since} 起）</p>
      <dl className="facts-row"><div><dt>聊天</dt><dd>{data.counts.chats} 次<small>共 {data.counts.turns} 句</small></dd></div><div><dt>看老照片</dt><dd>{n("memory")} 次</dd></div><div><dt>聽歌</dt><dd>{n("song")} 首</dd></div><div><dt>用說的指定去哪</dt><dd>{n("voice_destination")} 次</dd></div></dl>
      <div className="columns">
        <Section title="心情"><ul className="list">{data.moods.map((m) => <li key={m.id}><b>{when(m.createdAt)}</b><span>{MOOD_FACE[m.mood]} {MOOD_LABEL[m.mood]}<small>米莫說：{m.reply}</small></span></li>)}{!data.moods.length && <EmptyItem>還沒有心情紀錄。</EmptyItem>}</ul></Section>
        <Section title="常聽的歌"><ul className="list">{data.topSongs.map((s) => <li key={s.title}><b>{s.plays} 次</b><span>{s.title}</span></li>)}{!data.topSongs.length && <EmptyItem>還沒有聽歌紀錄。</EmptyItem>}</ul></Section>
      </div>
      <Section title="聊天重點">
        {!data.summaryAllowed ? <p>長者還沒有同意把聊天重點給家人看。聊天原文在聊完後就刪除，後台看不到。</p>
          : <ul className="list">{data.summaries.map((s) => <li key={s.id}><b>{when(s.createdAt)}</b><span>{s.summary} <Simulated on={s.provider === "mock"} label="模擬摘要" /></span></li>)}{!data.summaries.length && <EmptyItem>還沒有摘要。下次聊完天就會出現。</EmptyItem>}</ul>}
      </Section>
    </>
  );
}
