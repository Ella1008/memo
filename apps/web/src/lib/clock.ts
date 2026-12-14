import { useEffect, useState } from "react";

let offset = 0;
const listeners = new Set<() => void>();
/** 以伺服器時間為準，機器人本機時鐘不準也不影響 */
export function syncClock(serverNow: string) {
  offset = new Date(serverNow).getTime() - Date.now();
  for (const fn of listeners) fn();
}
export const now = () => new Date(Date.now() + offset);

export function useNow(everyMs = 1000): Date {
  const [t, set] = useState(now);
  useEffect(() => {
    const update = () => set(now());
    const id = setInterval(update, everyMs);
    listeners.add(update);
    return () => {
      clearInterval(id);
      listeners.delete(update);
    };
  }, [everyMs]);
  return t;
}
