import { useQuery } from "@tanstack/react-query";
import { api } from "./api.ts";
import { syncClock } from "./clock.ts";

export interface Config {
  now: string;
  elder: boolean;
  family: boolean;
  demo: { deviceCode: string; pin: string; email: string; password: string } | null;
  mapsBrowserKey: string | null;
  providers: { ai: "claude" | "gemini" | "mock"; maps: "google" | "mock"; sms: string; line: string; email: string; robot: string; music: string; asr?: "browser" | "whisper" };
}
const KEY = "memo.config";

export function useConfig() {
  return useQuery({
    queryKey: ["config"],
    staleTime: Infinity,
    queryFn: async () => {
      try {
        const c = await api<Config>("/config");
        syncClock(c.now);
        localStorage.setItem(KEY, JSON.stringify(c));
        return c;
      } catch (e) {
        // 斷網重開機時沿用上次的登入狀態，讓離線步驟看得到；真正的資料仍由後端驗證
        const old = localStorage.getItem(KEY);
        if (old) return JSON.parse(old) as Config;
        throw e;
      }
    },
  });
}
