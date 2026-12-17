import { ACTIVITY_CATEGORIES, ACTIVITY_CATEGORY_LABEL, addDays, MODE_LABEL, PLACE_TYPE_LABEL, PLACE_TYPES, TRAVEL_MODES, twDate, twWeekday, WEEKDAYS, longDate, type CalendarEventInput, type PlaceInput } from "@memo/shared";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { api, message } from "../lib/api.ts";
import { useNow } from "../lib/clock.ts";
import { useConfig } from "../lib/config.ts";
import { CATEGORY_ICON, CategoryChip } from "../ui/category.tsx";
import { MapView } from "../ui/MapView.tsx";
import { ConfirmButton, Dialog, Empty, EmptyItem, Field, ListInput, Section, Simulated, useSubmit } from "./ui.tsx";

type Place = PlaceInput & { id: string };
const usePlaceList = () => useQuery({ queryKey: ["places", "family"], queryFn: () => api<Place[]>("/family/places") });
const cleanPlace = (p: Place): PlaceInput => ({ name: p.name, type: p.type, address: p.address, googlePlaceId: p.googlePlaceId, lat: p.lat, lng: p.lng, mode: p.mode, estimatedMinutes: p.estimatedMinutes, directions: p.directions, note: p.note, mapUrl: p.mapUrl });
type EditPlace = { id: string | null; value: PlaceInput };

export function PlacesPage() {
  const { data } = usePlaceList();
  const { data: config } = useConfig();
  const [edit, setEdit] = useState<EditPlace | null>(null);
  const blank: PlaceInput = { name: "", type: "hospital", address: "", googlePlaceId: null, lat: null, lng: null, mode: "walk", estimatedMinutes: null, directions: [], note: "", mapUrl: "" };
  const hasHome = data?.some((p) => p.type === "home");
  return (
    <>
      <h1>常去地點 <Simulated on={config?.providers.maps === "mock"} label="地圖為模擬" /></h1>
      <p>長者說「帶我去＿＿」時，米莫只會從這裡和今天的行事曆挑選。</p>
      {data && !hasHome && <p className="callout">還沒有設定「住家」。設定之後長者才能說「我想回家」，米莫也才能算出門時間。<button className="link" onClick={() => setEdit({ id: null, value: { ...blank, type: "home", name: "我的家" } })}>現在設定</button></p>}
      <Section title="地點" action={<button className="primary" onClick={() => setEdit({ id: null, value: blank })}>新增地點</button>}>
        <ul className="list">{data?.map((p) => <li key={p.id}><b>{PLACE_TYPE_LABEL[p.type]}</b><span>{p.name}<small>{[p.address, MODE_LABEL[p.mode], p.estimatedMinutes && `約 ${p.estimatedMinutes} 分鐘`, p.directions.length > 0 && `有 ${p.directions.length} 步走法說明`].filter(Boolean).join("　")}</small>{p.lat === null && <small className="error">地圖位置還沒確認，米莫沒辦法用地圖帶路</small>}</span>
          <button className="link" onClick={() => setEdit({ id: p.id, value: cleanPlace(p) })}>編輯</button><ConfirmButton label="刪除" ask="用到它的行程會失去地點。" onConfirm={() => api(`/family/places/${p.id}`, { method: "DELETE" })} /></li>)}</ul>
        {data?.length === 0 && <Empty>還沒有地點。先新增住家和常去的醫院。</Empty>}
      </Section>
      {edit && <PlaceForm edit={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

interface Suggestion { placeId: string; main: string; secondary: string }
interface Geo { placeId: string | null; name: string; address: string; lat: number; lng: number }

function PlaceForm({ edit, onClose }: { edit: EditPlace; onClose: () => void }) {
  const { data: config } = useConfig();
  const [v, setV] = useState(edit.value);
  const [lines, setLines] = useState(edit.value.directions.map((d) => d.text).join("\n"));
  const [pinning, setPinning] = useState<number | null>(null);
  const [tips, setTips] = useState<Suggestion[]>([]);
  const [geoError, setGeoError] = useState("");
  const session = useRef<string>(crypto.randomUUID()); // 同一次輸入共用，Google 才會算成一次查詢
  const typed = useRef(false);
  const listId = useId();
  const set = (p: Partial<PlaceInput>) => setV((x) => ({ ...x, ...p }));
  const at = v.lat !== null && v.lng !== null ? { lat: v.lat, lng: v.lng } : null;

  useEffect(() => {
    if (!typed.current || v.address.trim().length < 2) return setTips([]);
    const t = setTimeout(() => {
      api<Suggestion[]>(`/family/maps/autocomplete?${new URLSearchParams({ q: v.address, session: session.current })}`).then(setTips, (e) => { setTips([]); setGeoError(message(e)); });
    }, 300);
    return () => clearTimeout(t);
  }, [v.address]);

  const apply = (g: Geo) => { typed.current = false; setTips([]); setGeoError(""); set({ address: g.address, googlePlaceId: g.placeId, lat: g.lat, lng: g.lng }); };
  const choose = async (s: Suggestion) => {
    typed.current = false;
    setTips([]);
    try {
      apply(await api<Geo>(`/family/maps/resolve?${new URLSearchParams({ placeId: s.placeId, session: session.current })}`));
      setV((x) => ({ ...x, name: x.name || s.main }));
    } catch (e) { setGeoError(message(e)); }
    session.current = crypto.randomUUID();
  };
  const locate = async () => {
    try { apply(await api<Geo>(`/family/maps/resolve?${new URLSearchParams({ address: v.address })}`)); } catch (e) { setGeoError(message(e)); }
  };
  const s = useSubmit(async () => {
    await api(edit.id ? `/family/places/${edit.id}` : "/family/places", { method: edit.id ? "PUT" : "POST", body: v });
  }, onClose);

  return (
    <Dialog title={edit.id ? "編輯地點" : "新增地點"} onClose={onClose} wide>
      <form className="place-form" onSubmit={(e) => void s.submit(e)}>
        <div className="form-grid">
          <Field label="類型"><select value={v.type} onChange={(e) => set({ type: e.target.value as PlaceInput["type"], ...(e.target.value === "home" && !v.name ? { name: "我的家" } : {}) })}>{PLACE_TYPES.map((t) => <option key={t} value={t}>{PLACE_TYPE_LABEL[t]}</option>)}</select></Field>
          <Field label="名稱" hint="長者平常怎麼叫它，例如：王阿姨家"><input required value={v.name} onChange={(e) => set({ name: e.target.value })} /></Field>
          <div className="field combo">
            <Field label="地址或地點名稱"><input required autoComplete="off" aria-describedby={listId} value={v.address} onChange={(e) => { typed.current = true; setGeoError(""); set({ address: e.target.value, googlePlaceId: null, lat: null, lng: null }); }} /></Field>
            <p id={listId} role="status" className="hint">{tips.length > 0 && `找到 ${tips.length} 個地點，請選一個`}</p>
            {tips.length > 0 && <ul aria-label="地點建議">{tips.map((t) => <li key={t.placeId}><button type="button" onClick={() => void choose(t)}><b>{t.main}</b><small>{t.secondary}</small></button></li>)}</ul>}
            {!at && v.address.trim().length > 1 && <button type="button" className="link" onClick={() => void locate()}>在地圖上找這個地址</button>}
            {geoError && <p className="error" role="alert">{geoError}</p>}
          </div>
          <Field label="怎麼去"><select value={v.mode} onChange={(e) => set({ mode: e.target.value as PlaceInput["mode"] })}>{TRAVEL_MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}</select></Field>
          <Field label="大概要幾分鐘" hint="依您的經驗填。米莫會和地圖比較，用比較久的那個"><input type="number" min={1} max={600} value={v.estimatedMinutes ?? ""} onChange={(e) => set({ estimatedMinutes: e.target.value ? Number(e.target.value) : null })} /></Field>
          <Field label="走法說明" hint="從家裡出發，一行寫一步。用長者熟悉的地標，米莫會一步一步念"><textarea rows={5} placeholder={"出門往右走，走到土地公廟\n看到紅綠燈，等綠燈再過馬路"} value={lines} onChange={(e) => { setLines(e.target.value); set({ directions: e.target.value.split("\n").map((l) => l.trim()).filter(Boolean).map((text, i) => ({ text, lat: v.directions[i]?.lat ?? null, lng: v.directions[i]?.lng ?? null })) }); }} /></Field>
          <Field label="Google 地圖連結" hint="可以貼 Google 地圖的分享連結。長者的行事曆和「帶我出門」會有按鈕直接打開"><input type="url" inputMode="url" placeholder="https://maps.app.goo.gl/…" value={v.mapUrl} onChange={(e) => set({ mapUrl: e.target.value.trim() })} /></Field>
          <Field label="備註"><input value={v.note} onChange={(e) => set({ note: e.target.value })} /></Field>
        </div>
        <div className="place-map">
          <div className="map-box">
            {at ? <MapView browserKey={config?.mapsBrowserKey ?? null} label="地點預覽" markers={[{ ...at, kind: v.type === "home" ? "home" : "dest", label: v.name || "這裡" }, ...v.directions.flatMap((d, i) => (d.lat !== null && d.lng !== null ? [{ lat: d.lat, lng: d.lng, kind: "step" as const, label: `${i + 1}` }] : []))]}
              onPick={(p) => { if (pinning === null) return set({ ...p, googlePlaceId: null }); set({ directions: v.directions.map((d, i) => (i === pinning ? { ...d, ...p } : d)) }); setPinning(null); }} />
              : <div className="map map-empty"><p>輸入地址並選一個結果，這裡會顯示地圖，請確認位置對不對。</p></div>}
          </div>
          {at && <p role="status">{pinning !== null ? `在地圖上點一下，第 ${pinning + 1} 步「${v.directions[pinning]?.text}」走完會到哪裡。` : "位置不對的話，在地圖上點正確的地方。"}</p>}
          {at && v.directions.length > 0 && <ol className="pin-steps">{v.directions.map((d, i) => <li key={i}>{d.text}<button type="button" className="link" aria-pressed={pinning === i} onClick={() => setPinning(pinning === i ? null : i)}>{d.lat === null ? "標位置" : "重標位置"}</button></li>)}</ol>}
          {at && v.directions.length > 0 && <small>標了位置的步驟，長者走到就會自動換下一步；沒標的要等長者說「好了」。</small>}
        </div>
        <div className="form-end">{s.error && <p className="error" role="alert">{s.error}</p>}{!at && v.address && <p className="muted">還沒確認位置也可以先存。</p>}<button className="primary" disabled={s.busy}>儲存地點</button></div>
      </form>
    </Dialog>
  );
}

/* ---------- 行事曆 ---------- */
type EventRow = CalendarEventInput & { id: string };
const TYPE = { visit: "回診", community: "社區活動", meal: "吃飯", friend: "找朋友", other: "其他" } as const;
const PLACE_FOR = { visit: "hospital", community: "community", meal: "restaurant", friend: "friend", other: null } as const;
type EditEvent = { id: string | null; value: CalendarEventInput };

export function FamilyCalendar() {
  const today = twDate(useNow(60_000));
  const { data } = useQuery({ queryKey: ["calendar", "places", "family"], queryFn: () => api<EventRow[]>("/family/events") });
  const places = usePlaceList();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [edit, setEdit] = useState<EditEvent | null>(null);
  const first = `${month}-01`;
  const nextMonth = addDays(`${month}-28`, 7).slice(0, 7);
  const days = Array.from({ length: 42 }, (_, i) => addDays(first, i - twWeekday(first))).filter((d, i) => i < 35 || d < `${nextMonth}-01`);
  const blank = (date: string): CalendarEventInput => ({ title: "", type: "community", date, time: "10:00", note: "", placeId: null, address: null, visit: null, category: "life", bring: [], remindMinutes: 5, speech: "" });
  const clean = (e: EventRow): CalendarEventInput => ({
    title: e.title, type: e.type, date: e.date, time: e.time, note: e.note, placeId: e.placeId, address: e.address,
    visit: e.visit && { hospital: e.visit.hospital, department: e.visit.department, room: e.visit.room, doctor: e.visit.doctor, bring: e.visit.bring },
    category: e.category, bring: e.bring, remindMinutes: e.remindMinutes, speech: e.speech,
  });
  const open = (e: EventRow) => setEdit({ id: e.id, value: clean(e) });
  const coming = data?.filter((e) => e.date >= today).slice(0, 12) ?? [];
  // 這個月沒有行程但之後有（例如展示資料在 2027 年），給一個捷徑
  const later = data?.some((e) => e.date.startsWith(month)) ? undefined : data?.find((e) => e.date > `${month}-31`);
  return (
    <>
      <h1>行事曆</h1>
      <div className="toolbar"><button onClick={() => setMonth(addDays(first, -1).slice(0, 7))}>上個月</button><b>{month.replace("-", " 年 ")} 月</b><button onClick={() => setMonth(nextMonth)}>下個月</button><button className="primary" onClick={() => setEdit({ id: null, value: blank(today) })}>新增行程</button>{later && <button onClick={() => setMonth(later.date.slice(0, 7))}>下一個行程在 {later.date.slice(0, 4)} 年 {Number(later.date.slice(5, 7))} 月</button>}</div>
      <ul className="cat-legend" aria-label="活動分類">{ACTIVITY_CATEGORIES.map((c) => <li key={c}><CategoryChip category={c} /></li>)}</ul>
      <div className="month">{WEEKDAYS.map((w) => <b key={w}>{w}</b>)}{days.map((d) => <div key={d} className={`${d.startsWith(month) ? "" : "dim"} ${d === today ? "today" : ""}`}><button className="day" aria-label={`在 ${longDate(d)} 新增行程`} onClick={() => setEdit({ id: null, value: blank(d) })}>{Number(d.slice(8))}</button>{data?.filter((e) => e.date === d).map((e) => { const Icon = CATEGORY_ICON[e.category]; return <button key={e.id} className={`ev cat-${e.category}`} title={`${ACTIVITY_CATEGORY_LABEL[e.category]}：${e.title}`} aria-label={`${e.time ?? ""} ${e.title}（${ACTIVITY_CATEGORY_LABEL[e.category]}），編輯`} onClick={() => open(e)}><Icon aria-hidden size={13} />{e.time} {e.title}</button>; })}</div>)}</div>
      <Section title="接下來"><ul className="list">{coming.map((e) => <li key={e.id}><b>{Number(e.date.slice(5, 7))}/{Number(e.date.slice(8))} {e.time}</b><span><CategoryChip category={e.category} /> {e.title}<small>{[TYPE[e.type], places.data?.find((p) => p.id === e.placeId)?.name ?? e.address ?? "沒有地點"].join("　")}</small></span><button className="link" onClick={() => open(e)}>編輯</button><ConfirmButton label="刪除" ask="要刪除這個行程嗎？" onConfirm={() => api(`/family/events/${e.id}`, { method: "DELETE" })} /></li>)}{!coming.length && <EmptyItem>接下來沒有行程。</EmptyItem>}</ul></Section>
      {edit && <EventForm edit={edit} places={places.data ?? []} onClose={() => setEdit(null)} />}
    </>
  );
}

function EventForm({ edit, places, onClose }: { edit: EditEvent; places: Place[]; onClose: () => void }) {
  const [v, setV] = useState(edit.value);
  const [where, setWhere] = useState<string>(edit.value.placeId ?? (edit.value.address ? "address" : ""));
  const set = (p: Partial<CalendarEventInput>) => setV((x) => ({ ...x, ...p }));
  const emptyVisit = { hospital: "", department: "", room: "", doctor: "", bring: [] };
  const setVisit = (p: Partial<NonNullable<CalendarEventInput["visit"]>>) => set({ visit: { ...(v.visit ?? emptyVisit), ...p } });
  const choose = (id: string) => {
    setWhere(id);
    const p = places.find((x) => x.id === id);
    set({ placeId: p?.id ?? null, address: id === "address" ? (v.address ?? "") : null });
    if (p && v.type === "visit" && !v.visit?.hospital) setVisit({ hospital: p.name });
  };
  const hospitals = places.filter((p) => p.type === "hospital");
  const sorted = [...places].sort((a, b) => Number(b.type === PLACE_FOR[v.type]) - Number(a.type === PLACE_FOR[v.type]));
  const s = useSubmit(() => api(edit.id ? `/family/events/${edit.id}` : "/family/events", { method: edit.id ? "PUT" : "POST", body: { ...v, visit: v.type === "visit" ? v.visit : null, address: v.address || null } }), onClose);
  return (
    <Dialog title={edit.id ? "編輯行程" : "新增行程"} onClose={onClose}><form className="form-grid" onSubmit={(e) => void s.submit(e)}>
      <Field label="類型"><select value={v.type} onChange={(e) => { const type = e.target.value as CalendarEventInput["type"]; set({ type, visit: type === "visit" ? (v.visit ?? emptyVisit) : v.visit, ...(type === "visit" ? { category: "medical" as const } : {}) }); }}>{Object.entries(TYPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      <Field label="名稱" hint="名稱有「相簿」「老歌」「拼圖」「配對」等字，長者端會出現直接打開的按鈕"><input required value={v.title} onChange={(e) => set({ title: e.target.value })} /></Field>
      <Field label="分類"><select value={v.category} onChange={(e) => set({ category: e.target.value as CalendarEventInput["category"] })}>{ACTIVITY_CATEGORIES.map((c) => <option key={c} value={c}>{ACTIVITY_CATEGORY_LABEL[c]}</option>)}</select></Field>
      <Field label="日期"><input type="date" required value={v.date} onChange={(e) => set({ date: e.target.value })} /></Field>
      <Field label="時間" hint={v.type === "visit" ? "看診時間" : "沒有固定時間可以空白，但不會提醒出門"}><input type="time" required={v.type === "visit"} value={v.time ?? ""} onChange={(e) => set({ time: e.target.value || null })} /></Field>
      {v.type === "visit" && <>
        <Field label="醫院" hint="和常去地點同名時，會自動帶入地點"><input required list="hospitals" value={v.visit?.hospital ?? ""} onChange={(e) => { setVisit({ hospital: e.target.value }); const p = hospitals.find((h) => h.name === e.target.value); if (p) { setWhere(p.id); set({ placeId: p.id, address: null }); } }} /><datalist id="hospitals">{hospitals.map((h) => <option key={h.id} value={h.name} />)}</datalist></Field>
        <Field label="科別"><input value={v.visit?.department ?? ""} onChange={(e) => setVisit({ department: e.target.value })} /></Field>
        <Field label="診間"><input value={v.visit?.room ?? ""} onChange={(e) => setVisit({ room: e.target.value })} /></Field>
        <Field label="醫師（填姓）"><input value={v.visit?.doctor ?? ""} onChange={(e) => setVisit({ doctor: e.target.value })} /></Field>
        <Field label="要帶的東西" hint="用頓號分開"><ListInput value={v.visit?.bring ?? []} placeholder="健保卡、藥單" onChange={(bring) => setVisit({ bring })} /></Field>
      </>}
      <Field label="地點" hint="選了地點，米莫才會提醒出門和帶路"><select value={where} onChange={(e) => choose(e.target.value)}><option value="">不用出門</option>{sorted.map((p) => <option key={p.id} value={p.id}>{p.name}（{PLACE_TYPE_LABEL[p.type]}）</option>)}<option value="address">直接輸入地址</option></select></Field>
      {where === "address" && <Field label="地址"><input required value={v.address ?? ""} onChange={(e) => set({ address: e.target.value })} /></Field>}
      {v.type !== "visit" && <Field label="要帶的東西" hint="用頓號分開，長者可以一項一項勾"><ListInput value={v.bring} placeholder="水壺、手機" onChange={(bring) => set({ bring })} /></Field>}
      <Field label="備註" hint="會顯示給長者看"><input value={v.note} onChange={(e) => set({ note: e.target.value })} /></Field>
      {v.type !== "visit" && <Field label="提前幾分鐘提醒" hint="填 0 就是活動開始時才提醒。提醒只在米莫畫面開著時跳出，不是背景推播"><input type="number" min={0} max={240} required value={v.remindMinutes} onChange={(e) => set({ remindMinutes: Number(e.target.value) })} /></Field>}
      <Field label="提醒時說的話（可空白）" hint={v.type === "visit" ? "回診當天早上會念這句；空白就由米莫說醫院、幾點看診和要帶的東西" : "空白就由米莫依分類說，例如懷舊活動會問「想不想看看以前的照片？」"}><input maxLength={200} value={v.speech} onChange={(e) => set({ speech: e.target.value })} /></Field>
      <div className="form-end">{s.error && <p className="error" role="alert">{s.error}</p>}<button className="primary" disabled={s.busy}>儲存行程</button></div>
    </form></Dialog>
  );
}
