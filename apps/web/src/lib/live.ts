import type { ServerEvent } from "@memo/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { syncClock } from "./clock.ts";
import { createStore } from "./store.ts";

export const connection = createStore({ online: true });

/** 伺服器每 10 秒會送一次時間；超過這麼久沒消息就當作斷線。Wi-Fi 中斷時瀏覽器不一定會立刻報錯。 */
const SILENCE_MS = 25_000;
const RETRY_MS = 3000;

/** 訂閱後端推送。資料有變時讓對應的查詢重新抓取，斷線會自動重連。 */
export function useLive(audience: "elder" | "family", enabled: boolean, onEvent?: (e: ServerEvent) => void) {
  const qc = useQueryClient();
  const handler = useRef(onEvent);
  handler.current = onEvent;
  useEffect(() => {
    if (!enabled) return;
    let es: EventSource | null = null;
    let dropped = false;
    let last = Date.now();
    let openedAt = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const lost = () => {
      es?.close();
      es = null;
      dropped = true;
      connection.set({ online: false });
      clearTimeout(retry);
      retry = setTimeout(open, RETRY_MS);
    };
    const open = () => {
      clearTimeout(retry);
      if (!navigator.onLine) {
        // 沒有網路時開機：先標示離線，等瀏覽器通知網路恢復
        dropped = true;
        connection.set({ online: false });
        return;
      }
      es?.close();
      last = Date.now();
      es = new EventSource(`/api/stream/${audience}`);
      es.onopen = () => {
        last = openedAt = Date.now();
        connection.set({ online: true });
        // 斷線期間可能漏掉事件，重連後全部重抓一次（登入失效時也會回到登入畫面）
        if (dropped) void qc.invalidateQueries();
        dropped = false;
      };
      es.onerror = () => {
        // 伺服器會定期換線。本來好好的連線斷掉時先馬上重連一次，失敗才算沒有網路
        if (navigator.onLine && openedAt && Date.now() - openedAt > 5000) {
          openedAt = 0;
          dropped = true;
          return open();
        }
        lost();
        if (navigator.onLine) void qc.invalidateQueries({ queryKey: ["config"] });
      };
      es.onmessage = (m) => {
        last = Date.now();
        const e = JSON.parse(m.data as string) as ServerEvent;
        if (e.type === "clock") syncClock(e.now);
        if (e.type === "changed") {
          void qc.invalidateQueries(e.topics.includes("all") ? {} : { predicate: (q) => e.topics.some((t) => q.queryKey.includes(t)) });
        }
        handler.current?.(e);
      };
    };
    open();
    const watchdog = setInterval(() => { if (es && Date.now() - last > SILENCE_MS) lost(); }, 5000);
    window.addEventListener("offline", lost);
    window.addEventListener("online", open);
    return () => {
      clearTimeout(retry);
      clearInterval(watchdog);
      window.removeEventListener("offline", lost);
      window.removeEventListener("online", open);
      es?.close();
    };
  }, [audience, enabled, qc]);
}
