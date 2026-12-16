import { ACTIVITY_CATEGORIES, ACTIVITY_CATEGORY_LABEL, ACTIVITY_STATUS_LABEL, ACTIVITY_STATUSES, addDays, longDate, MOOD_LABEL, MOODS, PARTICIPATION, PARTICIPATION_LABEL, twDate, twTime, type ActivityRecordInput, type CareRecordInput } from "@memo/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../lib/api.ts";
import { useNow } from "../lib/clock.ts";
import type { CalEvent, CareRecord } from "../lib/types.ts";
import { CategoryChip, type ActivityCategory } from "../ui/category.tsx";
import { ConfirmButton, Dialog, Empty, Field, Section, useSubmit } from "./ui.tsx";

type EventLite = { id: string; date: string; time: string | null; title: string; type: string };
const useEvents = () => useQuery({ queryKey: ["calendar", "places", "family"], queryFn: () => api<(EventLite & { visit: { hospital: string; department: string } | null })[]>("/family/events") });
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;

/* ---------- 活動紀錄 ---------- */
export function ActivityRecordsPage() {
  const today = twDate(useNow(60_000));
  const [month, setMonth] = useState(today.slice(0, 7));
  const [cat, setCat] = useState<ActivityCategory | "">("");
  const [edit, setEdit] = useState<CalEvent | null>(null);
  const { data } = useQuery({ queryKey: ["calendar", "activities", month], queryFn: () => api<CalEvent[]>(`/family/activities?month=${month}`) });
  const events = useEvents();
  const list = data?.filter((e) => !cat || e.category === cat) ?? [];
  const status = (e: CalEvent) => e.record?.status ?? "pending";
  const later = data && !data.length ? events.data?.find((e) => e.date > `${month}-31`) : undefined;
  const first = `${month}-01`;
  return (
    <>
      <h1>活動紀錄</h1>
      <p>長者在米莫上按的「完成了」「稍後提醒」「不參加」都會記在這裡。心情和參與程度只記長者自己選的，或照護者看到後填寫，系統不會自己推測。</p>
      <div className="toolbar">
        <button onClick={() => setMonth(addDays(first, -1).slice(0, 7))}>上個月</button>
        <label className="tool-label">月份<input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
        <button onClick={() => setMonth(addDays(`${month}-28`, 7).slice(0, 7))}>下個月</button>
        <label className="tool-label">分類<select value={cat} onChange={(e) => setCat(e.target.value as ActivityCategory | "")}><option value="">全部</option>{ACTIVITY_CATEGORIES.map((c) => <option key={c} value={c}>{ACTIVITY_CATEGORY_LABEL[c]}</option>)}</select></label>
        {later && <button onClick={() => setMonth(later.date.slice(0, 7))}>下一個活動在 {later.date.slice(0, 4)} 年 {Number(later.date.slice(5, 7))} 月</button>}
        <button onClick={() => print()}>列印</button>
      </div>
      <ul className="stat-row" aria-label="這個月的統計">
        {ACTIVITY_STATUSES.map((s) => <li key={s}><b>{list.filter((e) => status(e) === s).length}</b>{ACTIVITY_STATUS_LABEL[s]}</li>)}
      </ul>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="活動紀錄表">
        <table className="records">
          <thead><tr><th>日期</th><th>時間</th><th>活動</th><th>狀態</th><th>完成時間</th><th>參與程度</th><th>心情</th><th>註記</th><th><span className="sr-only">動作</span></th></tr></thead>
          <tbody>
            {list.map((e) => {
              const r = e.record;
              return (
                <tr key={e.id} className={e.date === today ? "is-today" : ""}>
                  <td>{md(e.date)}</td><td>{e.time ?? "整天"}</td>
                  <td><CategoryChip category={e.category} /> {e.title}</td>
                  <td className={`st-${status(e)}`}>{ACTIVITY_STATUS_LABEL[status(e)]}{r && <small>{r.updatedBy === "elder" ? "長者按的" : "照護者填的"}</small>}</td>
                  <td>{r?.completedAt ? twTime(new Date(r.completedAt)) : ""}</td>
                  <td>{r?.participation ? PARTICIPATION_LABEL[r.participation] : ""}</td>
                  <td>{r?.mood ? MOOD_LABEL[r.mood] : ""}</td>
                  <td>{r?.note}</td>
                  <td><button className="link" aria-label={`編輯 ${md(e.date)} ${e.title} 的紀錄`} onClick={() => setEdit(e)}>編輯</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {data && !list.length && <Empty>這個月沒有活動。</Empty>}
      {edit && <RecordForm e={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function RecordForm({ e, onClose }: { e: CalEvent; onClose: () => void }) {
  const [v, setV] = useState<ActivityRecordInput>({ status: e.record?.status ?? "pending", participation: e.record?.participation ?? null, mood: e.record?.mood ?? null, note: e.record?.note ?? "" });
  const s = useSubmit(() => api(`/family/activities/${e.id}`, { method: "PUT", body: v }), onClose);
  return (
    <Dialog title={`${md(e.date)} ${e.time ?? ""} ${e.title}`} onClose={onClose}>
      <form className="form-grid" onSubmit={(x) => void s.submit(x)}>
        <Field label="狀態"><select value={v.status} onChange={(x) => setV({ ...v, status: x.target.value as ActivityRecordInput["status"] })}>{ACTIVITY_STATUSES.map((k) => <option key={k} value={k}>{ACTIVITY_STATUS_LABEL[k]}</option>)}</select></Field>
        <Field label="參與程度" hint="長者說的或照護者看到的；不確定就不要填"><select value={v.participation ?? ""} onChange={(x) => setV({ ...v, participation: (x.target.value || null) as ActivityRecordInput["participation"] })}><option value="">沒有填</option>{PARTICIPATION.map((k) => <option key={k} value={k}>{PARTICIPATION_LABEL[k]}</option>)}</select></Field>
        <Field label="心情" hint="長者自己說的心情；不確定就不要填"><select value={v.mood ?? ""} onChange={(x) => setV({ ...v, mood: (x.target.value || null) as ActivityRecordInput["mood"] })}><option value="">沒有填</option>{MOODS.map((k) => <option key={k} value={k}>{MOOD_LABEL[k]}</option>)}</select></Field>
        <Field label="照護者註記"><textarea rows={3} maxLength={500} value={v.note} onChange={(x) => setV({ ...v, note: x.target.value })} /></Field>
        <div className="form-end">{s.error && <p className="error" role="alert">{s.error}</p>}<button className="primary" disabled={s.busy}>儲存紀錄</button></div>
      </form>
    </Dialog>
  );
}

/* ---------- 回診照護紀錄 ---------- */
const CARE_FIELDS = [["memory", "記憶"], ["mood", "情緒"], ["sleep", "睡眠"], ["medication", "用藥"], ["selfCare", "自理"], ["note", "其他"]] as const;
type EditCare = { id: string | null; value: CareRecordInput };

export function CareRecordsPage() {
  const today = twDate(useNow(60_000));
  const { data } = useQuery({ queryKey: ["care-records"], queryFn: () => api<CareRecord[]>("/family/care-records") });
  const events = useEvents();
  const [edit, setEdit] = useState<EditCare | null>(null);
  const nextVisit = events.data?.find((e) => e.type === "visit" && e.date >= today);
  const blank: CareRecordInput = { date: today, memory: "", mood: "", sleep: "", medication: "", selfCare: "", note: "" };
  return (
    <>
      <h1>回診照護紀錄</h1>
      <p>記下平常看到的記憶、情緒、睡眠、用藥和自理情形，回診時可以列印給醫師參考。這裡只記照護者自己觀察到的事，不放 AI 的推測。</p>
      {nextVisit && <p className="next-visit">下次回診：{longDate(nextVisit.date)} {nextVisit.time}　{nextVisit.visit?.hospital ?? nextVisit.title}{nextVisit.visit?.department ? `　${nextVisit.visit.department}` : ""}</p>}
      <div className="toolbar"><button className="primary" onClick={() => setEdit({ id: null, value: blank })}>新增紀錄</button><button onClick={() => print()}>列印給醫師看</button></div>
      <Section title={`紀錄（${data?.length ?? 0} 筆）`}>
        <div className="care-list">
          {data?.map((r) => (
            <article key={r.id} className="care-card">
              <header><h3>{longDate(r.date)}</h3><small>{r.author} 記錄</small>
                <span className="care-actions"><button className="link" onClick={() => setEdit({ id: r.id, value: { date: r.date, memory: r.memory, mood: r.mood, sleep: r.sleep, medication: r.medication, selfCare: r.selfCare, note: r.note } })}>編輯</button><ConfirmButton label="刪除" ask="要刪除這筆紀錄嗎？" onConfirm={() => api(`/family/care-records/${r.id}`, { method: "DELETE" })} /></span>
              </header>
              <dl>{CARE_FIELDS.filter(([k]) => r[k]).map(([k, label]) => <div key={k}><dt>{label}</dt><dd>{r[k]}</dd></div>)}</dl>
            </article>
          ))}
        </div>
        {data?.length === 0 && <Empty>還沒有紀錄。可以從今天開始記，回診時就有資料給醫師看。</Empty>}
      </Section>
      {edit && <CareForm edit={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function CareForm({ edit, onClose }: { edit: EditCare; onClose: () => void }) {
  const [v, setV] = useState(edit.value);
  const s = useSubmit(() => api(edit.id ? `/family/care-records/${edit.id}` : "/family/care-records", { method: edit.id ? "PUT" : "POST", body: v }), onClose);
  const HINT: Record<(typeof CARE_FIELDS)[number][0], string> = {
    memory: "例如：忘記吃過早餐，提醒後想起來", mood: "例如：下午比較焦躁，聽老歌後放鬆", sleep: "例如：半夜醒來一次", medication: "例如：按時服藥；漏吃一次", selfCare: "例如：自己穿衣、洗澡需要協助", note: "其他想讓醫師知道的事",
  };
  return (
    <Dialog title={edit.id ? "編輯照護紀錄" : "新增照護紀錄"} onClose={onClose}>
      <form className="form-grid" onSubmit={(x) => void s.submit(x)}>
        <Field label="日期"><input type="date" required value={v.date} onChange={(x) => setV({ ...v, date: x.target.value })} /></Field>
        {CARE_FIELDS.map(([k, label]) => <Field key={k} label={label} hint={HINT[k]}><textarea rows={2} maxLength={k === "note" ? 500 : 300} value={v[k]} onChange={(x) => setV({ ...v, [k]: x.target.value })} /></Field>)}
        <div className="form-end">{s.error && <p className="error" role="alert">{s.error}</p>}<button className="primary" disabled={s.busy}>儲存紀錄</button></div>
      </form>
    </Dialog>
  );
}
