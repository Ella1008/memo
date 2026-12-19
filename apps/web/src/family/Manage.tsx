import {
  CATEGORY_LABEL, CHANNEL_LABEL, CHANNELS, CONSENT_LABEL, EXPORT_DATASETS, LANGUAGES, MATERIAL_CATEGORIES, WEEKDAYS,
  type ElderProfileInput, type FamilyMemberInput, type MaterialInput, type ReminderInput, type SongInput, WATER_TIMES } from "@memo/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, message } from "../lib/api.ts";
import { useConfig } from "../lib/config.ts";
import type { Material, Song } from "../lib/types.ts";
import { useFamilyMe } from "./Family.tsx";
import { when } from "./Today.tsx";
import { ConfirmButton, Dialog, Empty, EmptyItem, Field, ListInput, Section, Simulated, useSubmit } from "./ui.tsx";

const del = (path: string) => () => api(path, { method: "DELETE" });
type Editing<T> = { id: string | null; value: T } | null;
const save = <T,>(path: string, e: NonNullable<Editing<T>>) => api(e.id ? `${path}/${e.id}` : path, { method: e.id ? "PUT" : "POST", body: e.value });

/* ---------- 長者資料 ---------- */
type ElderRow = ElderProfileInput & { id: string; deviceCode: string };
export function ElderPage() {
  const { data } = useQuery({ queryKey: ["elder-profile"], queryFn: () => api<ElderRow>("/family/elder") });
  return <><h1>長者資料</h1>{data ? <ElderForm key={data.id} initial={data} /> : <Empty>載入中…</Empty>}<Members /></>;
}
function ElderForm({ initial }: { initial: ElderRow }) {
  const [v, setV] = useState(initial);
  const [saved, setSaved] = useState(false);
  const set = (p: Partial<ElderRow>) => { setV({ ...v, ...p }); setSaved(false); };
  const { id: _id, deviceCode: _d, ...body } = v;
  const s = useSubmit(() => api("/family/elder", { method: "PUT", body }), () => setSaved(true));
  return (
    <>
      <form className="form-grid" onSubmit={(e) => void s.submit(e)}>
        <Field label="姓名"><input required value={v.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="米莫怎麼稱呼"><input required value={v.nickname} onChange={(e) => set({ nickname: e.target.value })} /></Field>
        <Field label="出生年（西元）"><input type="number" required min={1900} max={2000} value={v.birthYear} onChange={(e) => set({ birthYear: Number(e.target.value) })} /></Field>
        <Field label="出生地"><input value={v.birthplace} onChange={(e) => set({ birthplace: e.target.value })} /></Field>
        <Field label="以前的工作"><input value={v.occupation} onChange={(e) => set({ occupation: e.target.value })} /></Field>
        <Field label="學校與年代" hint="一行一間，例如：示範國小 1949–1955"><textarea rows={2} defaultValue={v.schools.map((x) => `${x.name} ${x.era}`.trim()).join("\n")} onChange={(e) => set({ schools: e.target.value.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.search(/\s\S*$/); return i > 0 ? { name: l.slice(0, i).trim(), era: l.slice(i).trim() } : { name: l, era: "" }; }) })} /></Field>
        <fieldset className="field"><legend>會說的語言</legend><div className="checks">{LANGUAGES.map((l) => <label key={l}><input type="checkbox" checked={v.languages.includes(l)} onChange={(e) => set({ languages: e.target.checked ? [...v.languages, l] : v.languages.filter((x) => x !== l) })} />{l}</label>)}</div></fieldset>
        <Field label="興趣" hint="用頓號分開"><ListInput value={v.interests} onChange={(interests) => set({ interests })} /></Field>
        <Field label="不想被提起的話題" hint="米莫聊天時會避開，用頓號分開"><ListInput value={v.sensitiveTopics} onChange={(sensitiveTopics) => set({ sensitiveTopics })} /></Field>
        <Field label="出門緩衝時間（分鐘）" hint="提早多久叫長者出門"><input type="number" min={0} max={120} value={v.bufferMinutes} onChange={(e) => set({ bufferMinutes: Number(e.target.value) })} /></Field>
        <Field label="走路速度" hint="地圖用一般人的速度估算，依長者狀況加時間"><select value={v.walkPaceFactor} onChange={(e) => set({ walkPaceFactor: Number(e.target.value) })}><option value={1}>和一般人差不多</option><option value={1.3}>慢一點（多三成時間）</option><option value={1.6}>慢很多（多六成時間）</option><option value={2}>需要兩倍時間</option></select></Field>
        <Field label="位置紀錄保留幾天"><input type="number" min={1} max={365} value={v.locationRetentionDays} onChange={(e) => set({ locationRetentionDays: Number(e.target.value) })} /></Field>
        <div className="form-end">{s.error && <p className="error" role="alert">{s.error}</p>}{saved && <p role="status" className="ok">已儲存</p>}<button className="primary" disabled={s.busy}>儲存長者資料</button></div>
      </form>
      <PinReset deviceCode={initial.deviceCode} />
    </>
  );
}
function PinReset({ deviceCode }: { deviceCode: string }) {
  const [pin, setPin] = useState("");
  const [done, setDone] = useState(false);
  const s = useSubmit(() => api("/family/elder/pin", { body: { pin } }), () => { setPin(""); setDone(true); });
  return (
    <Section title="米莫登入">
      <p>裝置碼：<code>{deviceCode}</code>　第一次設定米莫時輸入。</p>
      <form className="inline" onSubmit={(e) => void s.submit(e)}><Field label="重設長者密碼（4 到 6 個數字）"><input inputMode="numeric" pattern="\d{4,6}" required autoComplete="off" value={pin} onChange={(e) => { setPin(e.target.value); setDone(false); }} /></Field><button disabled={s.busy}>重設密碼</button></form>
      {s.error && <p className="error" role="alert">{s.error}</p>}{done && <p className="ok" role="status">密碼已更新，鎖定也解除了。</p>}
    </Section>
  );
}
function Members() {
  const { data } = useQuery({ queryKey: ["members"], queryFn: () => api<(FamilyMemberInput & { id: string })[]>("/family/members") });
  const [edit, setEdit] = useState<Editing<FamilyMemberInput>>(null);
  const blank: FamilyMemberInput = { name: "", relation: "", phone: "", email: "", lineUserId: "", isCaregiver: false, channels: ["sms"] };
  return (
    <Section title="家人與照護者" action={<button onClick={() => setEdit({ id: null, value: blank })}>新增家人</button>}>
      <ul className="list">{data?.map(({ id, ...m }) => <li key={id}><b>{m.relation}</b><span>{m.name}<small>{[m.phone, m.email, m.isCaregiver && "主要照護者", `通知：${m.channels.filter((c) => c !== "inapp").map((c) => CHANNEL_LABEL[c]).join("、") || "只看後台"}`].filter(Boolean).join("　")}</small></span>
        <button className="link" onClick={() => setEdit({ id, value: pickMember(m) })}>編輯</button><ConfirmButton label="刪除" ask={`要刪除${m.name}嗎？`} onConfirm={del(`/family/members/${id}`)} /></li>)}</ul>
      {data?.length === 0 && <Empty>還沒有家人。沒有設定照護者時，未回應的提醒只會出現在後台。</Empty>}
      {edit && <MemberForm edit={edit} onClose={() => setEdit(null)} />}
    </Section>
  );
}
const pickMember = ({ name, relation, phone, email, lineUserId, isCaregiver, channels }: FamilyMemberInput): FamilyMemberInput => ({ name, relation, phone, email, lineUserId, isCaregiver, channels });
function MemberForm({ edit, onClose }: { edit: NonNullable<Editing<FamilyMemberInput>>; onClose: () => void }) {
  const [v, setV] = useState(edit.value);
  const set = (p: Partial<FamilyMemberInput>) => setV({ ...v, ...p });
  const s = useSubmit(() => save("/family/members", { ...edit, value: v }), onClose);
  return (
    <Dialog title={edit.id ? "編輯家人" : "新增家人"} onClose={onClose}><form className="form-grid" onSubmit={(e) => void s.submit(e)}>
      <Field label="姓名"><input required value={v.name} onChange={(e) => set({ name: e.target.value })} /></Field>
      <Field label="關係" hint="長者端會顯示，例如：女兒"><input required value={v.relation} onChange={(e) => set({ relation: e.target.value })} /></Field>
      <Field label="電話"><input type="tel" value={v.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
      <Field label="Email"><input type="email" value={v.email} onChange={(e) => set({ email: e.target.value })} /></Field>
      <Field label="LINE 使用者 ID" hint="U 開頭的 ID，要先加官方帳號好友"><input value={v.lineUserId} onChange={(e) => set({ lineUserId: e.target.value })} /></Field>
      <fieldset className="field"><legend>用什麼方式通知</legend><div className="checks">{CHANNELS.filter((c) => c !== "inapp").map((c) => <label key={c}><input type="checkbox" checked={v.channels.includes(c)} onChange={(e) => set({ channels: e.target.checked ? [...v.channels, c] : v.channels.filter((x) => x !== c) })} />{CHANNEL_LABEL[c]}</label>)}</div></fieldset>
      <label className="check"><input type="checkbox" checked={v.isCaregiver} onChange={(e) => set({ isCaregiver: e.target.checked })} />主要照護者（提醒沒有回應時會收到通知）</label>
      <div className="form-end">{s.error && <p className="error" role="alert">{s.error}</p>}<button className="primary" disabled={s.busy}>儲存</button></div>
    </form></Dialog>
  );
}

/* ---------- 生活照護 ---------- */
const KIND = { medication: "吃藥", meal: "用餐", water: "喝水", other: "其他" } as const;
export function CarePage() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["reminder-rules", "reminders"], queryFn: () => api<(ReminderInput & { id: string })[]>("/family/reminders") });
  const [edit, setEdit] = useState<Editing<ReminderInput>>(null);
  const blank: ReminderInput = { kind: "medication", title: "", time: "08:00", weekdays: [0, 1, 2, 3, 4, 5, 6], detail: "", prepMinutes: 10, enabled: true };
  const clean = ({ kind, title, time, weekdays, detail, prepMinutes, enabled }: ReminderInput): ReminderInput => ({ kind, title, time, weekdays, detail, prepMinutes, enabled });
  const missing = WATER_TIMES.filter((time) => !data?.some((r) => r.kind === "water" && r.time === time));
  const addWater = useSubmit(async () => {
    for (const time of missing) await api("/family/reminders", { body: { ...blank, kind: "water", title: "喝水", time, prepMinutes: 0 } });
    await qc.invalidateQueries({ queryKey: ["reminder-rules"] });
  });
  return (
    <>
      <h1>生活照護</h1>
      <p>時間到了，米莫會自己跳出來並念給長者聽。90 秒沒有回應就通知照護者。回診提醒請在「行事曆」新增，米莫會在前一天晚上 7 點，以及看診前 2 小時、前 1 小時提醒。</p>
      <Section title="每天的提醒" action={<span className="row">{data && !data.some((r) => r.kind === "water") && <button disabled={addWater.busy} onClick={() => void addWater.submit()}>加入每天 {WATER_TIMES.length} 次喝水提醒</button>}<button className="primary" onClick={() => setEdit({ id: null, value: blank })}>新增提醒</button></span>}>
        <p className="muted">喝水提醒：連續 3 次沒有回應才通知家人。如果醫師要長者限制水分（例如心臟或腎臟疾病），請先問過醫師再設定次數。</p>
        {addWater.error && <p className="error" role="alert">{addWater.error}</p>}
        <ul className="list">{data?.slice().sort((a, b) => a.time.localeCompare(b.time)).map((r) => <li key={r.id} className={r.enabled ? "" : "off"}><b>{r.time}</b><span>{r.title}<small>{[KIND[r.kind], r.weekdays.length === 7 ? "每天" : `週${[...r.weekdays].sort().map((d) => WEEKDAYS[d]).join("、")}`, r.detail, r.kind === "medication" && r.prepMinutes > 0 && `提早 ${r.prepMinutes} 分鐘備藥`, !r.enabled && "已停用"].filter(Boolean).join("　")}</small></span>
          <button className="link" onClick={() => setEdit({ id: r.id, value: clean(r) })}>編輯</button><ConfirmButton label="刪除" ask="要刪除這個提醒嗎？" onConfirm={del(`/family/reminders/${r.id}`)} /></li>)}</ul>
        {data?.length === 0 && <Empty>還沒有提醒。先新增三餐和吃藥的時間。</Empty>}
      </Section>
      {edit && <ReminderForm edit={edit} onClose={() => setEdit(null)} />}
    </>
  );
}
function ReminderForm({ edit, onClose }: { edit: NonNullable<Editing<ReminderInput>>; onClose: () => void }) {
  const [v, setV] = useState(edit.value);
  const set = (p: Partial<ReminderInput>) => setV({ ...v, ...p });
  const s = useSubmit(() => save("/family/reminders", { ...edit, value: v }), onClose);
  return (
    <Dialog title={edit.id ? "編輯提醒" : "新增提醒"} onClose={onClose}><form className="form-grid" onSubmit={(e) => void s.submit(e)}>
      <Field label="類型"><select value={v.kind} onChange={(e) => { const kind = e.target.value as ReminderInput["kind"]; set({ kind, ...(kind === "water" && !v.title ? { title: "喝水" } : {}) }); }}>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      <Field label="名稱" hint={v.kind === "medication" || v.kind === "meal" ? "米莫會說「該吃＿＿囉」" : undefined}><input required value={v.title} placeholder="早上的藥" onChange={(e) => set({ title: e.target.value })} /></Field>
      <Field label="時間"><input type="time" required value={v.time} onChange={(e) => set({ time: e.target.value })} /></Field>
      {v.kind === "medication" && <Field label="提早幾分鐘提醒備藥" hint="填 0 就不提醒"><input type="number" min={0} max={120} value={v.prepMinutes} onChange={(e) => set({ prepMinutes: Number(e.target.value) })} /></Field>}
      <Field label="說明" hint="會念給長者聽，例如：血壓藥 1 顆，配溫開水"><input value={v.detail} onChange={(e) => set({ detail: e.target.value })} /></Field>
      <fieldset className="field"><legend>哪幾天</legend><div className="checks">{WEEKDAYS.map((w, d) => <label key={w}><input type="checkbox" checked={v.weekdays.includes(d)} onChange={(e) => set({ weekdays: e.target.checked ? [...v.weekdays, d] : v.weekdays.filter((x) => x !== d) })} />{w}</label>)}</div></fieldset>
      <label className="check"><input type="checkbox" checked={v.enabled} onChange={(e) => set({ enabled: e.target.checked })} />啟用</label>
      <div className="form-end">{s.error && <p className="error" role="alert">{s.error}</p>}<button className="primary" disabled={s.busy}>儲存</button></div>
    </form></Dialog>
  );
}

/* ---------- 懷舊素材 ---------- */
export function MaterialsPage() {
  const { data } = useQuery({ queryKey: ["materials"], queryFn: () => api<Material[]>("/family/materials") });
  const photos = useQuery({ queryKey: ["photos", "consents"], queryFn: () => api<{ allowed: boolean; photos: { id: string; fileId: string; createdAt: string; activity: string; feeling: string }[] }>("/family/photos") });
  const [edit, setEdit] = useState<Editing<MaterialInput>>(null);
  const [tagNote, setTagNote] = useState("");
  const qc = useQueryClient();
  const tagAll = useSubmit(async () => {
    const r = await api<{ count: number; ai: number }>("/family/materials/tags", { method: "POST" });
    setTagNote(r.ai ? `已用 AI 看圖替 ${r.count} 張照片加標籤。` : `已替 ${r.count} 張照片加標籤。現在沒有可用的 AI，標籤是從照片說明找關鍵字，不會推測年代。`);
    await qc.invalidateQueries({ queryKey: ["materials"] });
  });
  const tagOne = (id: string) => api(`/family/materials/${id}/tags`, { method: "POST" }).then(() => qc.invalidateQueries({ queryKey: ["materials"] }), (e: unknown) => setTagNote(message(e)));
  const blank: MaterialInput = { title: "", category: "family", era: "", place: "", people: "", source: "", story: "", pairedNowId: null };
  const clean = (m: Material): MaterialInput => ({ title: m.title, category: m.category as MaterialInput["category"], era: m.era, place: m.place, people: m.people, source: m.source, story: m.story, pairedNowId: m.pairedNowId });
  return (
    <>
      <h1>懷舊素材</h1>
      <p>上傳後可以改說明，但不能修改照片本身。米莫只會根據您填的內容發問，不會自己編故事。</p>
      <Section title="老照片、影片、錄音" action={<span className="row"><button onClick={() => void tagAll.submit()} disabled={tagAll.busy}>{tagAll.busy ? "加標籤中…" : "全部照片加標籤"}</button><button className="primary" onClick={() => setEdit({ id: null, value: blank })}>上傳素材</button></span>}>
        <p className="muted">標籤與推測年代用來依長者的出生年代推薦照片（10 到 30 歲那幾年的照片最容易引起回憶）。推測的年代只用來推薦，不會念給長者聽。</p>
        {tagAll.error && <p className="error" role="alert">{tagAll.error}</p>}{tagNote && <p className="ok" role="status">{tagNote}</p>}
        <ul className="gallery">{data?.map((m) => <li key={m.id}>{m.media === "photo" ? <img src={`/api/files/${m.fileId}`} alt={m.title} loading="lazy" /> : m.media === "video" ? <video src={`/api/files/${m.fileId}`} controls preload="metadata" /> : <audio src={`/api/files/${m.fileId}`} controls />}
          <b>{m.title}</b><small>{[CATEGORY_LABEL[m.category as keyof typeof CATEGORY_LABEL], m.era, m.place, m.people].filter(Boolean).join("　")}</small>{m.pairedNowId && <small>時光隧道：對照「{data.find((x) => x.id === m.pairedNowId)?.title}」</small>}
          {m.media === "photo" && <small className="tags">{m.tags.length ? `標籤：${m.tags.join("、")}` : "還沒有標籤"}{m.eraGuess ? `　看起來是 ${m.eraGuess} 年代` : ""}{m.tagSource && `（${m.tagSource === "ai" ? "AI 看圖" : "依說明文字"}）`}</small>}
          <span><button className="link" onClick={() => setEdit({ id: m.id, value: clean(m) })}>編輯說明</button>{m.media === "photo" && <button className="link" onClick={() => void tagOne(m.id)}>重新加標籤</button>}<ConfirmButton label="刪除" ask="會連原檔一起刪除。" onConfirm={del(`/family/materials/${m.id}`)} /></span></li>)}</ul>
        {data?.length === 0 && <Empty>還沒有素材。從一張長者熟悉的老照片開始。</Empty>}
      </Section>
      <Songs />
      <Section title="長者拍的照片">
        {photos.data && !photos.data.allowed ? <p>長者還沒有同意分享照片，所以這裡看不到。</p> : <ul className="gallery">{photos.data?.photos.map((p) => <li key={p.id}><img src={`/api/files/${p.fileId}`} alt={`${when(p.createdAt)} 的照片`} loading="lazy" /><b>{when(p.createdAt)}</b><small>在做：{p.activity || "沒有說"}</small><small>身體：{p.feeling || "沒有說"}（長者自己說的）</small></li>)}</ul>}
        {photos.data?.allowed && !photos.data.photos.length && <Empty>還沒有照片。</Empty>}
      </Section>
      {edit && <MaterialForm edit={edit} all={data ?? []} onClose={() => setEdit(null)} />}
    </>
  );
}
function MaterialForm({ edit, all, onClose }: { edit: NonNullable<Editing<MaterialInput>>; all: Material[]; onClose: () => void }) {
  const [v, setV] = useState(edit.value);
  const [file, setFile] = useState<File | null>(null);
  const set = (p: Partial<MaterialInput>) => setV({ ...v, ...p });
  const s = useSubmit(async () => {
    if (edit.id) return api(`/family/materials/${edit.id}`, { method: "PUT", body: v });
    if (!file) throw new Error("請選一個檔案");
    const form = new FormData();
    form.append("meta", JSON.stringify(v)); // 說明要在檔案之前，後端串流時才讀得到
    form.append("file", file);
    return api("/family/materials", { form });
  }, onClose);
  return (
    <Dialog title={edit.id ? "編輯說明" : "上傳素材"} onClose={onClose}><form className="form-grid" onSubmit={(e) => void s.submit(e)}>
      {!edit.id && <Field label="檔案" hint="照片（JPG、PNG、WebP）、影片（MP4、WebM）或錄音，30 MB 以內"><input type="file" required accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,audio/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>}
      <Field label="名稱"><input required value={v.title} onChange={(e) => set({ title: e.target.value })} /></Field>
      <Field label="分類"><select value={v.category} onChange={(e) => set({ category: e.target.value as MaterialInput["category"] })}>{MATERIAL_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</select></Field>
      <Field label="年代"><input value={v.era} placeholder="1960 年代" onChange={(e) => set({ era: e.target.value })} /></Field>
      <Field label="地點"><input value={v.place} onChange={(e) => set({ place: e.target.value })} /></Field>
      <Field label="人物"><input value={v.people} onChange={(e) => set({ people: e.target.value })} /></Field>
      <Field label="來源" hint="誰提供的，或從哪裡取得授權"><input value={v.source} onChange={(e) => set({ source: e.target.value })} /></Field>
      <Field label="故事" hint="米莫只會用這裡寫的內容"><textarea rows={3} value={v.story} onChange={(e) => set({ story: e.target.value })} /></Field>
      <Field label="時光隧道：同一個地方後來的照片"><select value={v.pairedNowId ?? ""} onChange={(e) => set({ pairedNowId: e.target.value || null })}><option value="">不對照</option>{all.filter((m) => m.media === "photo" && m.id !== edit.id).map((m) => <option key={m.id} value={m.id}>{m.title}（{m.era}）</option>)}</select></Field>
      <div className="form-end">{s.error && <p className="error" role="alert">{s.error}</p>}<button className="primary" disabled={s.busy}>{s.busy ? "上傳中…" : "儲存"}</button></div>
    </form></Dialog>
  );
}
function Songs() {
  const { data } = useQuery({ queryKey: ["songs", "family"], queryFn: () => api<Song[]>("/family/songs") });
  const { data: config } = useConfig();
  const [edit, setEdit] = useState<Editing<SongInput>>(null);
  const [note, setNote] = useState("");
  const upload = async (id: string, f: File | undefined) => {
    if (!f) return;
    const form = new FormData();
    form.append("file", f);
    try { await api(`/family/songs/${id}/audio`, { form }); setNote("音檔已上傳，長者端會播放這個檔案。"); } catch (e) { setNote(message(e)); }
  };
  return (
    <Section title="老歌" action={<button onClick={() => setEdit({ id: null, value: { title: "", artist: "", language: "國語", decade: 1960, category: "國語老歌" } })}>新增歌曲</button>}>
      <p>沒有音檔的歌會播放示範音色 <Simulated on={config?.providers.music === "mock"} label="模擬音源" />。請上傳您有權使用的音檔。</p>
      {note && <p className="callout" role="status">{note}</p>}
      <ul className="list">{data?.map((s) => <li key={s.id}><b>{s.title}</b><span>{s.artist}<small>{s.language}　{s.decade} 年代　{s.fileId ? "已有音檔" : "沒有音檔"}</small></span>
        <label className="link file">上傳音檔<input type="file" accept="audio/*" onChange={(e) => void upload(s.id, e.target.files?.[0])} /></label>
        <button className="link" onClick={() => setEdit({ id: s.id, value: { title: s.title, artist: s.artist, language: s.language, decade: s.decade, category: s.category } })}>編輯</button><ConfirmButton label="刪除" ask="要刪除這首歌嗎？" onConfirm={del(`/family/songs/${s.id}`)} /></li>)}</ul>
      {edit && <SongForm edit={edit} onClose={() => setEdit(null)} />}
    </Section>
  );
}
function SongForm({ edit, onClose }: { edit: NonNullable<Editing<SongInput>>; onClose: () => void }) {
  const [v, setV] = useState(edit.value);
  const set = (p: Partial<SongInput>) => setV({ ...v, ...p });
  const s = useSubmit(() => save("/family/songs", { ...edit, value: v }), onClose);
  return (
    <Dialog title={edit.id ? "編輯歌曲" : "新增歌曲"} onClose={onClose}><form className="form-grid" onSubmit={(e) => void s.submit(e)}>
      <Field label="歌名"><input required value={v.title} onChange={(e) => set({ title: e.target.value })} /></Field><Field label="歌手"><input value={v.artist} onChange={(e) => set({ artist: e.target.value })} /></Field>
      <Field label="語言"><select value={v.language} onChange={(e) => set({ language: e.target.value, category: `${e.target.value}老歌` })}>{["國語", "台語", "客語", "日語"].map((l) => <option key={l}>{l}</option>)}</select></Field>
      <Field label="年代"><select value={v.decade} onChange={(e) => set({ decade: Number(e.target.value) })}>{[1920, 1930, 1940, 1950, 1960, 1970, 1980, 1990, 2000].map((d) => <option key={d} value={d}>{d} 年代</option>)}</select></Field>
      <div className="form-end">{s.error && <p className="error" role="alert">{s.error}</p>}<button className="primary" disabled={s.busy}>儲存</button></div>
    </form></Dialog>
  );
}

/* ---------- 隱私 ---------- */
interface Privacy { guardian: boolean; consents: { scope: keyof typeof CONSENT_LABEL; granted: boolean; by: string | null; at: string | null }[]; audit: { id: string; actor: string; action: string; target: string; createdAt: string }[]; locationCount: number; retentionDays: number }
export function PrivacyPage() {
  const { data } = useQuery({ queryKey: ["privacy", "consents"], queryFn: () => api<Privacy>("/family/privacy") });
  const me = useFamilyMe();
  const [note, setNote] = useState("");
  if (!data) return <Empty>載入中…</Empty>;
  return (
    <>
      <h1>隱私與同意</h1>
      <Section title="長者同意了什麼">
        <p>{data.guardian ? "您是法定代理人，可以代替長者決定。每次更改都會留下紀錄。" : "只有長者本人能在米莫的「設定」裡更改，家屬看得到但不能代為同意。"}</p>
        <ul className="list">{data.consents.map((c) => <li key={c.scope}><b>{c.granted ? "同意" : "不同意"}</b><span>{CONSENT_LABEL[c.scope].title}<small>{c.at ? `${when(c.at)}　由${c.by === "elder" ? "長者本人" : "法定代理人"}決定` : "還沒有決定過，視為不同意"}</small></span>
          {data.guardian && <ConfirmButton className="link" label={c.granted ? "撤回同意" : "代為同意"} ask="會留下紀錄。" onConfirm={() => api("/family/consents", { body: { scope: c.scope, granted: !c.granted } })} />}</li>)}</ul>
      </Section>
      <Section title="匯出去識別化資料">
        <p>下載成 CSV，Excel 或 Python（pandas）都能直接開，可用於成效評估或研究。</p>
        <ul className="bullets"><li>長者的姓名、稱呼換成「長者A」，家屬與照護者換成「家屬1」「家屬2」…</li><li>電話、Email、地址一律遮蔽；心情、健康回報、聊天重點等文字裡出現的也會替換。</li><li>出生年只留年代，出生地只留地區。日期會保留，方便看前後變化。</li></ul>
        <p className="muted">去識別化不等於完全匿名：搭配其他資料仍可能認出本人，下載的檔案請妥善保管。每次下載都會記在下面的操作紀錄。</p>
        <ul className="list">{(Object.entries(EXPORT_DATASETS) as [string, string][]).map(([k, label]) => <li key={k}><b>{label}</b><span><a className="button" href={`/api/family/export/${k}.csv`} download>下載 CSV</a></span></li>)}</ul>
      </Section>
      <Section title="位置紀錄"><p>目前有 {data.locationCount} 筆，超過 {data.retentionDays} 天自動刪除。保留天數可以在「長者資料」修改。</p><ConfirmButton className="danger" label="刪除全部位置紀錄" ask="刪除後無法復原。" onConfirm={del("/family/locations")} /></Section>
      <Section title="操作紀錄"><ul className="list">{data.audit.map((a) => <li key={a.id}><b>{when(a.createdAt)}</b><span>{a.actor} {a.action}：{a.target}</span></li>)}{!data.audit.length && <EmptyItem>還沒有紀錄。</EmptyItem>}</ul></Section>
      <Password />
      {me.data?.isDemo && <Section title="重設展示資料"><p>把虛構長者「王奶奶」的所有資料還原成一開始的樣子，包含行程、照片、通知和紀錄。</p><ConfirmButton className="danger" label="重設展示資料" ask="目前的展示資料會全部清掉。" onConfirm={() => api("/family/reset-demo", { method: "POST" }).then(() => setNote("已還原"))} />{note && <p className="ok" role="status">{note}</p>}</Section>}
    </>
  );
}
function Password() {
  const [v, setV] = useState({ current: "", next: "" });
  const [done, setDone] = useState(false);
  const s = useSubmit(() => api("/family/password", { body: v }), () => { setV({ current: "", next: "" }); setDone(true); });
  return (
    <Section title="我的登入密碼">
      <form className="inline" onSubmit={(e) => void s.submit(e)}>
        <Field label="目前的密碼"><input type="password" required autoComplete="current-password" value={v.current} onChange={(e) => setV({ ...v, current: e.target.value })} /></Field>
        <Field label="新密碼（至少 10 個字）"><input type="password" required minLength={10} autoComplete="new-password" value={v.next} onChange={(e) => { setV({ ...v, next: e.target.value }); setDone(false); }} /></Field>
        <button disabled={s.busy}>更改密碼</button>
      </form>
      {s.error && <p className="error" role="alert">{s.error}</p>}{done && <p className="ok" role="status">密碼已更改，其他裝置上的登入已失效。</p>}
    </Section>
  );
}
