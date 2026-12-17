import { ACTIVITY_STATUS_LABEL, activityLink, activityPath, addDays, dayMark, longDate, MOOD_FACE, MOOD_LABEL, MOODS, PARTICIPATION, PARTICIPATION_LABEL, spokenTime, twDate, twTime, twWeekday, WEEKDAYS } from "@memo/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Camera, Check, MapPin, PartyPopper, ChevronLeft, ChevronRight, Clock3, Gamepad2, Images, Music, Undo2, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { api, message } from "../lib/api.ts";
import { useNow } from "../lib/clock.ts";
import type { CalEvent } from "../lib/types.ts";
import { say, stopPageVoice } from "../lib/voice.ts";
import { CategoryChip } from "../ui/category.tsx";
import { useMe } from "./hooks.ts";
import { Page } from "./Shell.tsx";

const plain = (s: string) => s.replace(/（.*?）|\(.*?\)/g, "");
const dayWord = (date: string, today: string) => (date === today ? "今天" : date === addDays(today, 1) ? "明天" : longDate(date).replace(" ", ""));

/** 念給長者聽的內容。當天的活動有家屬設定的語音就照念 */
function describe(e: CalEvent, today: string, nick: string) {
  if (e.speech && e.date === today) return e.speech;
  return [
    `${nick ? `${nick}，` : ""}${dayWord(e.date, today)}${e.time ? spokenTime(e.time) : ""}，${plain(e.title)}。`,
    e.visit && `要去${plain(e.visit.hospital)}${e.visit.department ? `看${e.visit.department}` : ""}。`,
    e.place && `地點在${e.place}。`,
    e.bring.length > 0 && `要帶${e.bring.join("、")}。`,
    e.note,
  ].filter(Boolean).join("");
}

/* ---------- 行事曆：月總覽＋當天的活動 ---------- */
export function CalendarPage() {
  const today = twDate(useNow(30_000));
  const [month, setMonth] = useState(today.slice(0, 7));
  const [picked, setPicked] = useState(today);
  // 日期換了（過了半夜或示範工具跳日期）就跟著回到今天
  useEffect(() => { setMonth(today.slice(0, 7)); setPicked(today); }, [today]);
  useEffect(() => stopPageVoice, []);
  const { data } = useQuery({ queryKey: ["calendar", month], queryFn: () => api<CalEvent[]>(`/elder/calendar?month=${month}`) });
  const first = `${month}-01`;
  const next = addDays(`${month}-28`, 7).slice(0, 7);
  const days = Array.from({ length: 42 }, (_, i) => addDays(first, i - twWeekday(first))).filter((d, i) => i < 35 || d < `${next}-01`);
  const move = (m: string) => { setMonth(m); setPicked(m === today.slice(0, 7) ? today : `${m}-01`); };
  const on = (d: string) => data?.filter((e) => e.date === d) ?? [];
  const list = on(picked);
  const upNext = picked === today ? list.find((e) => (e.record?.status ?? "pending") !== "done" && e.record?.status !== "skipped") : undefined;
  const pickedMark = dayMark(picked);
  const read = () => void say((pickedMark ? `${dayWord(picked, today)}是${pickedMark.name}${pickedMark.off ? "，放假的日子" : ""}。` : "") + (list.length ? `${dayWord(picked, today)}有${list.length}項活動。${list.map((e) => `${e.time ? spokenTime(e.time) : ""}，${plain(e.title)}`).join("。")}。` : `${dayWord(picked, today)}沒有安排活動。`));
  const [y, m] = month.split("-").map(Number);
  return (
    <Page title={`${y}年${m}月`} className="cal" side={
      <div className="row">
        <button className="btn btn-plain" onClick={() => move(addDays(first, -1).slice(0, 7))}><ChevronLeft aria-hidden />上個月</button>
        <button className="btn btn-plain" onClick={() => move(next)}>下個月<ChevronRight aria-hidden /></button>
        {picked !== today && <button className="btn btn-plain" onClick={() => move(today.slice(0, 7))}>回到今天</button>}
        <button className="btn btn-yes" onClick={read}><Volume2 aria-hidden />念給我聽</button>
      </div>
    }>
      <div className="cal-grid" role="group" aria-label={`${y}年${m}月，點日期看那天的活動`}>
        {WEEKDAYS.map((w) => <b key={w}>{w}</b>)}
        {days.map((d) => {
          const es = on(d);
          const mark = dayMark(d);
          const tail = `${d === today ? "，今天" : ""}${es.length ? `，有 ${es.length} 項活動` : ""}`;
          const dots = es.length > 0 && <i className="dots" aria-hidden>{es.slice(0, 3).map((e) => <i key={e.id} className={`dot cat-${e.category}`} />)}</i>;
          const cls = `${d === today ? "today" : ""} ${d.startsWith(month) ? "" : "dim"} ${mark?.off ? "off" : ""}`;
          if (!mark) return <button key={d} className={cls} aria-pressed={d === picked} aria-label={`${longDate(d)}${tail}`} onClick={() => setPicked(d)}>{Number(d.slice(8))}{dots}</button>;
          // 有節日的格子：名稱直接由畫面上的字組成（語音操作說「7 大雪」對得上），其餘說明只給螢幕閱讀器
          const short = mark.name.endsWith("連假") && !mark.name.startsWith("春節") ? "連假" : mark.name.split(/[、・]/)[0]!;
          const [md, weekday] = longDate(d).split(" ");
          return (
            <button key={d} className={cls} aria-pressed={d === picked} onClick={() => setPicked(d)}>
              <span className="sr-only">{md!.split("月")[0]}月</span>{Number(d.slice(8))}<span className="sr-only">日 {weekday}，</span>
              <small className="day-mark">{!mark.off && <PartyPopper aria-hidden />}{short}</small>
              <span className="sr-only">{short !== mark.name ? `（${mark.name}）` : ""}{mark.off ? "，放假" : ""}{tail}</span>{dots}
            </button>
          );
        })}
      </div>
      <section className="cal-day" aria-labelledby="cal-day-title">
        <h2 id="cal-day-title">{picked === today ? `今天　${longDate(picked)}` : longDate(picked)}{pickedMark && <span className={`day-tag ${pickedMark.off ? "off" : ""}`}>{pickedMark.off ? "放假　" : <PartyPopper aria-hidden />}{pickedMark.name}</span>}</h2>
        {list.map((e) => <ActivityCard key={e.id} e={e} today={today} next={e === upNext} />)}
        {data && list.length === 0 && <p className="empty">這天沒有安排活動。</p>}
        <p className="cal-note">米莫畫面開著的時候，時間到了會在畫面上提醒您。這不是手機的背景通知，關掉米莫就不會響。</p>
      </section>
    </Page>
  );
}

const LINK_ICON = { memory: Images, album: Camera, songs: Music, game: Gamepad2 } as const;

function ActivityCard({ e, today, next }: { e: CalEvent; today: string; next: boolean }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const nick = useMe().data?.nickname ?? "";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const r = e.record;
  const status = r?.status ?? "pending";
  const checked = r?.checked ?? [];
  const link = activityLink(e.title);
  const LinkIcon = link ? LINK_ICON[link.kind] : null;
  const isToday = e.date === today, future = e.date > today;
  const act = async (body: object, reply?: string) => {
    setBusy(true);
    setError("");
    try {
      await api(`/elder/activities/${e.id}`, { body });
      if (reply) void say(reply);
    } catch (err) { setError(message(err)); }
    setBusy(false);
    void qc.invalidateQueries({ queryKey: ["calendar"] });
  };
  const setStatus = (s: "done" | "postponed" | "skipped", reply: string) => act({ status: s }, reply);
  return (
    <article className={`act ${status} ${next ? "next" : ""}`} aria-labelledby={`act-${e.id}`} ref={next ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}>
      <header>
        <b className="act-time">{e.time ? spokenTime(e.time) : "整天"}</b>
        <CategoryChip category={e.category} />
        <span className={`act-status st-${status}`}>{next && status === "pending" ? "下一個" : ACTIVITY_STATUS_LABEL[status]}{status === "done" && r?.completedAt ? `　${spokenTime(twTime(new Date(r.completedAt)))}` : ""}</span>
      </header>
      <h3 id={`act-${e.id}`}>{e.title}</h3>
      {(e.visit || e.place || e.note) && (
        <dl className="act-facts">
          {e.visit && <div><dt>看診</dt><dd>{e.visit.hospital}　{e.visit.department}</dd></div>}
          {e.place && <div><dt>地點</dt><dd>{e.place}</dd></div>}
          {e.note && <div><dt>說明</dt><dd>{e.note}</dd></div>}
        </dl>
      )}
      {e.bring.length > 0 && (
        <div className="bring" role="group" aria-label="要帶的東西，帶好了就點一下">
          <span>要帶</span>
          {e.bring.map((b) => {
            const on = checked.includes(b);
            return <button key={b} className="btn check" role="checkbox" aria-checked={on} disabled={busy} onClick={() => void act({ checked: on ? checked.filter((x) => x !== b) : [...checked, b] })}><i aria-hidden>{on && <Check />}</i>{b}</button>;
          })}
        </div>
      )}
      {link && LinkIcon && <button className="btn btn-yes act-link" onClick={() => void navigate(activityPath(link))}><LinkIcon aria-hidden />{link.label}</button>}
      {e.mapUrl && <a className="btn btn-yes act-link" href={e.mapUrl} target="_blank" rel="noreferrer"><MapPin aria-hidden />在 Google 地圖看{e.place}</a>}
      <div className="act-buttons">
        {!future && <button className="btn btn-plain" aria-pressed={status === "done"} disabled={busy} onClick={() => void setStatus("done", "好，記下來了，您做得很好。")}><Check aria-hidden />{status === "done" ? "已完成" : "完成了"}</button>}
        {isToday && status !== "done" && <button className="btn btn-plain" aria-pressed={status === "postponed"} disabled={busy} onClick={() => void setStatus("postponed", "好，十分鐘後我再提醒您。")}><Clock3 aria-hidden />稍後提醒</button>}
        <button className="btn btn-plain" onClick={() => void say(describe(e, today, nick))}><Volume2 aria-hidden />念給我聽</button>
        {status !== "done" && <button className="btn btn-plain" aria-pressed={status === "skipped"} disabled={busy} onClick={() => void setStatus("skipped", "好，這次不參加，沒有關係。")}><Ban aria-hidden />{status === "skipped" ? "未參加" : "不參加"}</button>}
        {status !== "pending" && <button className="btn btn-plain" disabled={busy} onClick={() => void act({ status: "pending" }, "好，改回來了。")}><Undo2 aria-hidden />改回來</button>}
      </div>
      {status === "done" && (
        <div className="act-after">
          <p>參加得怎麼樣？想說再選，不選也可以。</p>
          <div className="row" role="group" aria-label="參加得怎麼樣">
            {PARTICIPATION.map((p) => <button key={p} className="btn btn-choice" aria-pressed={r?.participation === p} disabled={busy} onClick={() => void act({ participation: r?.participation === p ? null : p })}>{PARTICIPATION_LABEL[p]}</button>)}
          </div>
          <div className="row act-moods" role="group" aria-label="現在的心情">
            {MOODS.map((md) => <button key={md} className="btn btn-choice" aria-pressed={r?.mood === md} disabled={busy} onClick={() => void act({ mood: r?.mood === md ? null : md })}><span aria-hidden>{MOOD_FACE[md]}</span>{MOOD_LABEL[md]}</button>)}
          </div>
        </div>
      )}
      {error && <p className="note warn" role="alert">{error}</p>}
    </article>
  );
}
