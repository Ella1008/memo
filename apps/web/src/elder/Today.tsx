import { useQuery } from "@tanstack/react-query";
import { TrendingUp, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api } from "../lib/api.ts";
import { say, stopPageVoice } from "../lib/voice.ts";
import { METRICS, TrendChart, type Key, type Trend } from "../ui/TrendChart.tsx";
import { Page } from "./Shell.tsx";

interface Summary { chats: string[] | null; text: string; status: string[]; did: string[]; attention: string[] }

/** 今日摘要：到現在為止的紀錄，和家人在後台看到的是同一份 */
export function TodaySummaryPage() {
  const { data } = useQuery({ queryKey: ["summary", "today", "reminders", "calendar", "moods", "chats", "photos", "trips"], queryFn: () => api<Summary>("/elder/summary") });
  useEffect(() => stopPageVoice, []);
  const col = (title: string, items: string[], empty: string) => (
    <section><h2>{title}</h2>{items.length ? <ul>{items.map((x) => <li key={x}>{x}</li>)}</ul> : <p>{empty}</p>}</section>
  );
  return (
    <Page title="今日摘要" className="summary" side={<div className="row"><button className="btn btn-lg btn-yes" disabled={!data} onClick={() => void say(data!.text)}><Volume2 aria-hidden />念給我聽</button><Link className="btn btn-lg btn-plain" to="/elder/trend"><TrendingUp aria-hidden />認知趨勢</Link></div>}>
      {!data ? <p className="empty">我在整理今天的事…</p> : (
        <>
          <p className="summary-text">{data.text}</p>
          <div className="summary-cols">
            {col("做了什麼", data.did, "今天還沒有活動紀錄")}
            {col("今天狀況", data.status, "還沒有說心情或身體怎麼樣")}
            {col("要留意", data.attention, "沒有要特別留意的事")}
          </div>
          <div className="summary-chats">{col("聊天重點", data.chats ?? [], data.chats ? "今天還沒有聊天重點" : "您沒有同意寫聊天重點，所以這裡是空的。可以到「設定」打開。")}</div>
        </>
      )}
    </Page>
  );
}

/** 給長者看的說明：只說這是什麼，不解讀好壞 */
const PLAIN: Record<Key, string> = {
  avgLength: "您一句話大約說幾個字。",
  richness: "您說話用了多少不一樣的字。",
  repeatRatio: "同一次聊天裡，再說一次同一件事的比例。",
  charsPerMinute: "您一分鐘大約說幾個字。",
};
/** 認知趨勢：一次只看一張大圖 */
export function TrendPage() {
  const { data } = useQuery({ queryKey: ["cognition", "chats", "consents"], queryFn: () => api<Trend & { isDemo: boolean }>("/elder/cognition") });
  const [key, setKey] = useState<Key>("avgLength");
  const metric = METRICS.find((m) => m.key === key)!;
  return (
    <Page title="認知趨勢" className="trend-page" side={data?.isDemo && <span className="tag">展示資料：數字是虛構的</span>}>
      {!data ? <p className="empty">我在畫圖…</p> : (
        <>
          <div className="trend-pick" role="group" aria-label="想看哪一張圖">{METRICS.map((m) => <button key={m.key} className="btn btn-lg btn-choice" aria-pressed={m.key === key} onClick={() => setKey(m.key)}>{m.title}</button>)}</div>
          <div className="trend-main">
            {data.weeks.length < 2 ? <p className="empty">再多跟我聊幾次天，這裡就會有圖。</p> : <TrendChart key={key} weeks={data.weeks} metric={metric} />}
            <div className="trend-words">
              <p>{PLAIN[key]}</p>
              <p>單位是「{metric.unit}」，每週一個點。</p>
              <p className="trend-note">這不是檢查，也不是診斷。有時高、有時低很正常。想多了解，可以請家人陪您問醫師。</p>
              {!data.consent && <p>您還沒有同意整理聊天重點，所以新的聊天不會畫進來。</p>}
            </div>
          </div>
        </>
      )}
    </Page>
  );
}
