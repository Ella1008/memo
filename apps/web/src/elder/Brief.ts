import { dayMark, longDate, spokenTime, twDate, twTime } from "@memo/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "../lib/api.ts";
import { now } from "../lib/clock.ts";
import type { CalEvent } from "../lib/types.ts";
import { say } from "../lib/voice.ts";
import { banner, useMe } from "./hooks.ts";

const plain = (s: string) => s.replace(/（.*?）|\(.*?\)/g, "");
export const greeting = (hhmm: string) => {
  const h = Number(hhmm.slice(0, 2));
  return h < 5 ? "夜深了" : h < 11 ? "早安" : h < 14 ? "午安" : h < 18 ? "下午好" : "晚安";
};

/** 「王奶奶，早安！今天是12月16日星期三。今天的行事曆有2項：早上10點，晨間伸展操；下午3點，長青唱歌班。」 */
export function todayBrief(nick: string, events: CalEvent[], at: Date): string {
  const today = twDate(at);
  const list = events.filter((e) => e.date === today).sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
  const mark = dayMark(today);
  const head = `${nick ? `${nick}，` : ""}${greeting(twTime(at))}！今天是${longDate(today).replace(" ", "")}${mark ? `，${mark.name}${mark.off ? "，放假的日子" : ""}` : ""}。`;
  if (list.length === 0) return `${head}今天沒有安排活動，好好休息喔。`;
  const items = list.map((e) => `${e.time ? `${spokenTime(e.time)}，` : ""}${plain(e.title)}`).join("；");
  return `${head}今天的行事曆有${list.length}項：${items}。時間快到的時候，我會再提醒您。`;
}

/** 這次打開米莫有沒有念過；重新整理或重新打開才會再念 */
let briefed = false;

/** 每次打開米莫（長者碰過畫面、聲音可以出來之後），念一次今天一整天的行程，字也顯示在畫面上 */
export function useOpeningBrief(awake: boolean) {
  const me = useMe();
  const qc = useQueryClient();
  const ready = awake && me.isFetched;
  useEffect(() => {
    if (!ready || briefed) return;
    briefed = true;
    void (async () => {
      const at = now();
      const month = twDate(at).slice(0, 7);
      const events = await qc.fetchQuery({ queryKey: ["calendar", month], queryFn: () => api<CalEvent[]>(`/elder/calendar?month=${month}`) }).catch(() => null);
      if (!events) return;
      const text = todayBrief(me.data?.nickname ?? "", events, at);
      banner.set({ text });
      await say(text);
      if (banner.get().text === text) banner.set({ text: "" });
    })();
  }, [ready]);
}
