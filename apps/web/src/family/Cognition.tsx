import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../lib/api.ts";
import { useFamilyMe } from "./Family.tsx";
import { Empty, Section, Simulated } from "./ui.tsx";

interface WeekPoint { week: string; chats: number; utterances: number; avgLength: number; richness: number; repeatRatio: number; charsPerMinute: number | null }
interface Trend { since: string; weeks: WeekPoint[]; consent: boolean }

type Key = "avgLength" | "richness" | "repeatRatio" | "charsPerMinute";
const METRICS: { key: Key; title: string; unit: string; hint: string; fmt: (v: number) => string }[] = [
  { key: "avgLength", title: "平均每句字數", unit: "字", hint: "一句話說得多長。慢慢變短，可能是表達變吃力。", fmt: (v) => v.toFixed(1) },
  { key: "richness", title: "詞彙豐富度", unit: "%", hint: "每 50 個字裡有幾成是不同的字。越高代表用字越多樣。", fmt: (v) => (v * 100).toFixed(0) },
  { key: "repeatRatio", title: "重複敘事比例", unit: "%", hint: "同一次聊天裡，把先前說過的事幾乎原樣再說一次的比例。", fmt: (v) => (v * 100).toFixed(0) },
  { key: "charsPerMinute", title: "語速", unit: "字/分鐘", hint: "用說的時候每分鐘幾個字。只算有量到說話時間的句子。", fmt: (v) => v.toFixed(0) },
];

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

// 圖的座標（viewBox 單位）
const W = 340, H = 170, L = 40, R = 12, T = 14, B = 26;

function niceRange(values: number[]): [number, number] {
  let lo = Math.min(...values), hi = Math.max(...values);
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.25;
  lo -= pad; hi += pad;
  return [Math.max(0, lo), hi];
}

/** 每 3 週標一次日期，最後一週一定標；太靠近最後一週的就不標，免得字疊在一起 */
const showTick = (i: number, n: number) => i === n - 1 || (i % 3 === 0 && n - 1 - i >= 2);

function TrendChart({ weeks, metric }: { weeks: WeekPoint[]; metric: (typeof METRICS)[number] }) {
  const [hover, setHover] = useState<number | null>(null);
  const pts = weeks.map((w, i) => ({ i, w, v: w[metric.key] })).filter((p): p is { i: number; w: WeekPoint; v: number } => p.v !== null);
  if (pts.length < 2) return <p className="muted">資料還不夠畫趨勢（至少要兩週）。</p>;
  const [lo, hi] = niceRange(pts.map((p) => p.v));
  const x = (i: number) => L + (i / Math.max(1, weeks.length - 1)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const ticks = [lo, (lo + hi) / 2, hi];
  const path = pts.map((p, k) => `${k ? "L" : "M"}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
  const first = pts[0]!.v, last = pts[pts.length - 1]!.v;
  const h = hover === null ? null : pts.find((p) => p.i === hover) ?? null;
  return (
    <figure className="trend">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${metric.title}，${md(pts[0]!.w.week)} 那週 ${metric.fmt(first)}${metric.unit}，最近一週 ${metric.fmt(last)}${metric.unit}`}
        onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => <g key={t}><line className="grid" x1={L} x2={W - R} y1={y(t)} y2={y(t)} /><text className="axis" x={L - 6} y={y(t) + 4} textAnchor="end">{metric.fmt(t)}</text></g>)}
        {weeks.map((w, i) => showTick(i, weeks.length) && <text key={w.week} className="axis" x={x(i)} y={H - 6} textAnchor="middle">{md(w.week)}</text>)}
        <path className="line" d={path} />
        {h && <line className="crosshair" x1={x(h.i)} x2={x(h.i)} y1={T} y2={H - B} />}
        {pts.map((p) => <circle key={p.i} className="dot" cx={x(p.i)} cy={y(p.v)} r={hover === p.i ? 5.5 : 4} />)}
        {/* 透明的大範圍感應區，滑鼠或手指靠近就顯示數字 */}
        {pts.map((p) => <rect key={p.i} x={x(p.i) - (W - L - R) / weeks.length / 2} y={0} width={(W - L - R) / weeks.length} height={H} fill="transparent" onMouseEnter={() => setHover(p.i)} onTouchStart={() => setHover(p.i)} />)}
      </svg>
      {h && <div className="trend-tip" style={{ left: `${(x(h.i) / W) * 100}%` }}><b>{metric.fmt(h.v)} {metric.unit}</b><span>{md(h.w.week)} 那週 · 聊 {h.w.chats} 次</span></div>}
    </figure>
  );
}

export function CognitionPage() {
  const { data } = useQuery({ queryKey: ["cognition", "chats", "consents"], queryFn: () => api<Trend>("/family/cognition") });
  const [table, setTable] = useState(false);
  const me = useFamilyMe();
  if (!data) return <Empty>載入中…</Empty>;
  return (
    <>
      <h1>認知趨勢 <Simulated on={!!me.data?.isDemo} label="展示資料：數字是虛構的" /></h1>
      <p className="muted">最近 12 週（{data.since} 起），每週一個點。數字是從長者跟米莫聊天時說的話算出來的。</p>
      <p className="notice"><b>這不是診斷。</b>數字會受心情、身體狀況、聊的話題影響，一兩週的起伏很正常。請看長期的方向；如果好幾週都往同一個方向變，再和醫師討論。</p>
      {!data.consent && <p className="notice">長者目前沒有同意整理聊天內容，所以新的聊天不會算進來。可以在「隱私與同意」頁查看。</p>}
      {!data.weeks.length ? <Empty>還沒有資料。長者跟米莫聊過天後，下週就會開始出現。</Empty> : (
        <>
          <div className="row"><button type="button" className="button" aria-pressed={table} onClick={() => setTable((t) => !t)}>{table ? "看圖表" : "看數字表格"}</button></div>
          {table ? (
            <div className="table-wrap"><table className="data">
              <thead><tr><th scope="col">那週（週一）</th><th scope="col">聊天次數</th>{METRICS.map((m) => <th key={m.key} scope="col">{m.title}（{m.unit}）</th>)}</tr></thead>
              <tbody>{data.weeks.map((w) => <tr key={w.week}><th scope="row">{w.week}</th><td>{w.chats}</td>{METRICS.map((m) => <td key={m.key}>{w[m.key] === null ? "—" : m.fmt(w[m.key]!)}</td>)}</tr>)}</tbody>
            </table></div>
          ) : (
            <div className="trend-grid">{METRICS.map((m) => <Section key={m.key} title={m.title}><p className="muted small">{m.hint}</p><TrendChart weeks={data.weeks} metric={m} /></Section>)}</div>
          )}
        </>
      )}
      <Section title="怎麼算的">
        <ul className="bullets">
          <li>每次聊天結束時，只把長者說的話算成上面幾個數字存起來，原文照樣立刻刪除。數字保留一年。</li>
          <li>中文以「字」為單位；標點、空白不算。</li>
          <li>語速要用說的才量得到；用打字的聊天不算語速。</li>
          <li>匯出：「隱私與同意」頁可以下載去識別化的「對話量化指標」，帶去給醫師參考。</li>
        </ul>
      </Section>
    </>
  );
}
