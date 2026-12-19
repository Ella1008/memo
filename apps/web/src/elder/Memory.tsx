import { CATEGORY_LABEL, MATERIAL_CATEGORIES } from "@memo/shared";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Baby, BookOpen, BriefcaseBusiness, Camera, Hourglass, Lamp, MoveHorizontal, Sparkles, Store, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { api } from "../lib/api.ts";
import type { Material, Recommendations } from "../lib/types.ts";
import { listen, say, stopPageVoice } from "../lib/voice.ts";
import { PhotoStack } from "../ui/PhotoStack.tsx";
import { VoiceState } from "./MemoFace.tsx";
import { Page } from "./Shell.tsx";

const ICON = { childhood: Baby, school: BookOpen, work: BriefcaseBusiness, family: Users, hometown: Store, festival: Lamp };
const TONE = { childhood: "ochre", school: "blue", work: "brown", family: "rose", hometown: "green", festival: "plum" };
export const useMaterials = () => useQuery({ queryKey: ["materials"], queryFn: () => api<Material[]>("/elder/materials") });
const useRecommendations = () => useQuery({ queryKey: ["recommendations", "materials"], queryFn: () => api<Recommendations>("/elder/recommendations") });
/** 依出生年代推薦的照片，放在 /elder/memory/recommended */
const RECOMMENDED = "recommended";

export function MemoryPage() {
  const { data } = useMaterials();
  const tunnels = data?.filter((m) => m.pairedNowId && data.some((x) => x.id === m.pairedNowId)) ?? [];
  const rec = useRecommendations();
  return (
    <Page title="回憶時光" className="memory">
      <div className="memory-grid">
        {MATERIAL_CATEGORIES.map((c) => {
          const Icon = ICON[c];
          const n = data?.filter((m) => m.category === c).length ?? 0;
          return <Link key={c} to={c} className={`tile tone-${TONE[c]}`}><Icon aria-hidden /><span>{CATEGORY_LABEL[c]}</span><small>{n} 張</small></Link>;
        })}
      </div>
      <div className="memory-entries">
        {!!rec.data?.photos.length && <Link to={RECOMMENDED} className="tunnel-entry"><Sparkles aria-hidden /><span><b>為您推薦的照片</b>您年輕時候那個年代的回憶</span></Link>}
        <Link to="/elder/album" className="tunnel-entry album-entry"><Camera aria-hidden /><span><b>我的相簿</b>米莫幫您拍的照片</span></Link>
        {tunnels.length > 0 && <Link to="tunnel" className="tunnel-entry"><Hourglass aria-hidden /><span><b>時光隧道</b>看看同一個地方，以前和現在</span></Link>}
      </div>
    </Page>
  );
}

/** 每次只問一個問題；回答不儲存，也隨時可以略過 */
function Question({ material }: { material: Material }) {
  const [q, setQ] = useState("");
  const [state, setState] = useState<"asking" | "thanks" | "skipped">("asking");
  const asked = useRef<string[]>([]);
  const run = useRef(0);
  const ask = async () => {
    const id = ++run.current;
    setState("asking");
    const r = await api<{ question: string }>(`/elder/materials/${material.id}/question`, { body: { asked: asked.current } }).catch(() => ({ question: "看著這張照片，您第一個想到什麼？" }));
    if (run.current !== id) return;
    asked.current.push(r.question);
    setQ(r.question);
    if (!(await say(r.question)) || run.current !== id) return;
    const t = await listen("page", 25_000);
    if (run.current !== id || !t) return;
    if (/(不想|不要|不知道|不記得|忘記|算了)/.test(t)) return skip();
    setState("thanks");
    void say("謝謝您跟我說。");
  };
  const skip = () => {
    run.current++;
    setState("skipped");
    void say("好，我們看看就好。");
  };
  useEffect(() => {
    asked.current = [];
    setQ("");
    void ask();
    return () => {
      run.current++;
      stopPageVoice();
    };
  }, [material.id]);
  return (
    <div className="question">
      <p className="question-text" aria-live="polite">{state === "asking" ? q || "我想想要問什麼…" : state === "thanks" ? "謝謝您跟我說。" : "好，我們看看就好。"}</p>
      <div className="question-buttons">
        <button className="btn btn-lg btn-plain" onClick={() => void ask()}>{state === "asking" ? "換一個問題" : "再問我一題"}</button>
        {state === "asking" && <button className="btn btn-lg btn-plain" onClick={skip}>不想說</button>}
        <VoiceState />
      </div>
    </div>
  );
}

const facts = (m: Material) => [m.era, m.place, m.people].filter(Boolean).join("　");

export function MemoryCategory() {
  const { category = "" } = useParams();
  const { data } = useMaterials();
  const rec = useRecommendations();
  const recommended = category === RECOMMENDED;
  const reasons = new Map(rec.data?.photos.map((r) => [r.id, r.reason]));
  const list = recommended ? (rec.data?.photos ?? []).flatMap((r) => data?.filter((m) => m.id === r.id) ?? []) : data?.filter((m) => m.category === category) ?? [];
  const [i, setI] = useState(0);
  const m = list[Math.min(i, list.length - 1)];
  const photos = list.filter((x) => x.media === "photo");
  const title = recommended ? "為您推薦的照片" : CATEGORY_LABEL[category as keyof typeof CATEGORY_LABEL] ?? "回憶時光";
  if (!m) return <Page title={title} side={<BackToMemory />}><p className="empty">{data ? "這裡還沒有照片。可以請家人放一些進來。" : "我在找照片…"}</p></Page>;
  return (
    <Page title={title} side={<BackToMemory />} className="viewer">
      <figure>
        {m.media === "photo" ? <PhotoStack items={photos.map((x) => ({ fileId: x.fileId, alt: x.title }))} index={photos.indexOf(m)} /> : m.media === "video" ? <video src={`/api/files/${m.fileId}`} controls /> : <audio src={`/api/files/${m.fileId}`} controls />}
        {/AI生成/.test(m.source) && <span className="ai-tag">AI生成・懷舊情境示意圖</span>}
        <figcaption><b>{m.title}</b><span>{facts(m)}</span>{recommended && reasons.get(m.id) && <span>{reasons.get(m.id)}</span>}{m.source && <small>來源：{m.source}</small>}</figcaption>
      </figure>
      <div className="viewer-side">
        <Question material={m} />
        {list.length > 1 && <div className="row"><button className="btn btn-lg btn-plain" onClick={() => setI((i + list.length - 1) % list.length)}><ArrowLeft aria-hidden />上一張</button><button className="btn btn-lg btn-plain" onClick={() => setI((i + 1) % list.length)}>下一張<ArrowRight aria-hidden /></button></div>}
      </div>
    </Page>
  );
}
const BackToMemory = () => <Link className="btn btn-plain btn-lg" to="/elder/memory">看別的回憶</Link>;

export function TimeTunnel() {
  const { data } = useMaterials();
  const pairs = (data ?? []).flatMap((then) => {
    const now = data?.find((x) => x.id === then.pairedNowId);
    return now ? [{ then, now }] : [];
  });
  const [i, setI] = useState(0);
  const [pos, setPos] = useState(50);
  const pair = pairs[i % Math.max(1, pairs.length)];
  if (!pair) return <Page title="時光隧道" side={<BackToMemory />}><p className="empty">還沒有可以對照的照片。</p></Page>;
  const show = (v: number, text: string) => { setPos(v); void say(text); };
  return (
    <Page title={`時光隧道：${pair.then.place || pair.then.title}`} side={<BackToMemory />} className="tunnel">
      <div className="compare">
        {/* 兩張都是原圖，只用遮罩決定露出多少，不對照片做任何處理 */}
        <img key={pair.now.id} src={`/api/files/${pair.now.fileId}`} alt={pair.now.title} />
        <img key={pair.then.id} className="compare-then" src={`/api/files/${pair.then.fileId}`} alt={pair.then.title} style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} />
        <span className="compare-tag left" hidden={pos < 18}>以前　{pair.then.era}</span><span className="compare-tag right" hidden={pos > 82}>後來　{pair.now.era}</span>
        <i className="compare-line" style={{ left: `${pos}%` }}><MoveHorizontal aria-hidden /></i>
        <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} aria-label="左右拖拉，看以前和後來" aria-valuetext={`以前露出 ${pos}%`} />
      </div>
      <div className="tunnel-buttons">
        <button className="btn btn-xl btn-plain" aria-pressed={pos === 100} onClick={() => show(100, "這是以前的樣子。")}>看以前</button>
        <button className="btn btn-xl btn-plain" aria-pressed={pos === 50} onClick={() => show(50, "左邊是以前，右邊是後來。")}>今昔對比</button>
        <button className="btn btn-xl btn-plain" aria-pressed={pos === 0} onClick={() => show(0, "這是後來的樣子。")}>看後來</button>
      </div>
      <div className="tunnel-side"><Question material={pair.then} />{pairs.length > 1 && <button className="btn btn-lg btn-yes" onClick={() => { setI(i + 1); setPos(50); }}>看下一個地方<ArrowRight aria-hidden /></button>}</div>
    </Page>
  );
}
