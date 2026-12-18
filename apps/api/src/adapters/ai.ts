import type { Candidate, DestinationResult } from "@memo/shared";

export interface ElderContext {
  nickname: string;
  birthYear: number;
  birthplace: string;
  schools: { name: string; era: string }[];
  occupation: string;
  interests: string[];
  sensitiveTopics: string[];
}
export interface Turn {
  role: "user" | "assistant";
  text: string;
}
export interface MaterialFacts {
  title: string;
  era: string;
  place: string;
  people: string;
  story: string;
}
/** 要加標籤的照片，以及家屬寫的說明（只當參考） */
export interface PhotoInput {
  bytes: Buffer;
  mime: string;
  title: string;
  place: string;
  category: string;
}
export interface PhotoTags {
  tags: string[];
  /** 看起來的年代，例如 1960；看不出來是 null */
  decade: number | null;
}
export type MoodKey = "great" | "good" | "okay" | "sad" | "upset";
export const ACTIVITIES = {
  chat: "陪我聊天", memory: "回憶時光", songs: "聽聽老歌", family: "我的家人",
} as const;
export type ActivityKey = keyof typeof ACTIVITIES;

export interface AiProvider {
  readonly name: "claude" | "gemini" | "mock";
  chat(elder: ElderContext, language: string, history: Turn[], text: string): Promise<string>;
  summarize(elder: ElderContext, turns: Turn[]): Promise<string>;
  mood(elder: ElderContext, mood: MoodKey, note: string): Promise<{ reply: string; activity: ActivityKey }>;
  memoryQuestion(elder: ElderContext, m: MaterialFacts, asked: string[]): Promise<string>;
  destination(text: string, candidates: Candidate[]): Promise<DestinationResult>;
  /** 依當天紀錄寫給家屬看的兩三句摘要；records 是一行一筆的事實 */
  dailySummary(elder: ElderContext, records: string[]): Promise<string>;
  tagPhoto(photo: PhotoInput): Promise<PhotoTags>;
}

export interface RawDestination {
  intent: "navigate" | "other";
  candidate_keys: string[];
  place_query: string | null;
}

/**
 * 把模型的答案收斂到允許的範圍：清單外的 key 一律丟掉，
 * 有兩個以上可能就是 ambiguous，永遠不替長者猜。
 */
export function resolveAiDestination(raw: RawDestination, candidates: Candidate[]): DestinationResult {
  if (raw.intent !== "navigate") return { status: "not_navigation" };
  const byPlace = new Map<string, Candidate>();
  for (const key of raw.candidate_keys) {
    const c = candidates.find((x) => x.key === key);
    if (!c) continue;
    const id = c.placeId ?? c.key;
    const prev = byPlace.get(id);
    if (!prev || (prev.eventTime === null && c.eventTime !== null)) byPlace.set(id, c);
  }
  const keys = [...byPlace.values()].map((c) => c.key);
  if (keys.length === 1) return { status: "matched", key: keys[0]! };
  if (keys.length > 1) return { status: "ambiguous", keys: keys.slice(0, 4) };
  return { status: "not_found", query: raw.place_query?.trim() || null };
}
