import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../lib/api.ts";
import { METRICS, TrendChart, type Trend } from "../ui/TrendChart.tsx";
import { useFamilyMe } from "./Family.tsx";
import { Empty, Section, Simulated } from "./ui.tsx";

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
