import type { OccurrenceView } from "@memo/shared";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api, cached } from "../lib/api.ts";
import { createStore } from "../lib/store.ts";
import type { Contact, Me, PlaceButton, Plan } from "../lib/types.ts";
import { listen, overlayActive, say, stopPageVoice, voice, voiceFree } from "../lib/voice.ts";

export const camera = createStore({ on: false });
export const banner = createStore({ text: "" });

export const useMe = () => useQuery({ queryKey: ["me", "device", "elder"], queryFn: () => cached("me", () => api<Me>("/elder/me")) });
export const useContacts = () => useQuery({ queryKey: ["contacts", "members"], queryFn: () => cached("contacts", () => api<Contact[]>("/elder/contacts")) });
export const usePlans = () => useQuery({ queryKey: ["travel", "plans", "calendar"], queryFn: () => cached("plans", () => api<Plan[]>("/elder/travel/today")) });
export const usePlaces = () => useQuery({ queryKey: ["places"], queryFn: () => cached("places", () => api<PlaceButton[]>("/elder/places")) });
export const OCCURRENCE_KEY = ["occurrence", "reminders"];
export const useOccurrence = () => useQuery({ queryKey: OCCURRENCE_KEY, queryFn: async () => (await api<{ occurrence: OccurrenceView | null }>("/elder/occurrence")).occurrence, refetchInterval: 30_000 });

/**
 * 米莫先說一句，再自動聽長者回答。id 改變就換下一句。
 * onHear 回傳 false 代表聽不懂，米莫會請長者再說一次。
 */
export function usePrompt(id: string | null, text: string, onHear?: (t: string) => boolean | void) {
  const handler = useRef(onHear);
  handler.current = onHear;
  useEffect(() => {
    if (id === null) return;
    let alive = true;
    void (async () => {
      const ok = await say(text);
      // 被全螢幕提醒打斷時，等提醒結束再說一次
      if (!ok && alive && overlayActive()) {
        await voiceFree();
        if (alive) await say(text);
      }
      while (alive && handler.current) {
        const t = await listen("page", 20_000);
        if (!alive) return;
        if (t === null) {
          if (voice.get().mic !== "ok") return;
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
        if (handler.current?.(t) === false && alive) await say("不好意思，請再說一次。");
      }
    })();
    return () => {
      alive = false;
      stopPageVoice();
    };
  }, [id]);
}
