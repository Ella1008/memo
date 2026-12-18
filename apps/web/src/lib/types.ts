import type { ACTIVITY_CATEGORIES, ACTIVITY_STATUSES, LatLng, MOODS, NavStep, OccurrenceView, PARTICIPATION, PlaceType, TravelMode } from "@memo/shared";

export interface Me { name: string; nickname: string; languages: string[]; battery: number | null; dock: "undocked" | "returning" | "charging" | "failed" }
export interface Trip { id: string; destinationName: string; destination: LatLng | null; address: string; mode: TravelMode; status: "awaiting_confirm" | "navigating" | "arrived" | "stopped"; steps: NavStep[]; path: LatLng[]; warnings: string[]; minutes: number | null; currentStep: number; replans: number }
export interface Plan { id: string; eventId: string; title: string; time: string | null; note: string; destinationName: string; destination: LatLng | null; address: string; mapUrl: string; mode: TravelMode; minutes: number; departTime: string | null; summary: string; source: string; steps: NavStep[]; path: LatLng[]; past: boolean }
export type TripTarget = { kind: "place"; placeId: string } | { kind: "event"; eventId: string } | { kind: "search"; name: string; address: string; lat: number; lng: number };
export type AskResult =
  | { status: "confirm"; trip: Trip; say: string }
  | { status: "choose"; options: { target: TripTarget; name: string; detail: string }[]; say: string }
  | { status: "not_found" | "not_navigation"; say: string };
export interface PlaceButton { id: string; name: string; type: PlaceType; mode: TravelMode; address: string; mapUrl: string }
export interface Contact { id: string; name: string; relation: string; phone: string; isCaregiver: boolean }
export interface Material { id: string; fileId: string; media: "photo" | "video" | "audio"; title: string; category: string; era: string; place: string; people: string; source: string; story: string; pairedNowId: string | null; tags: string[]; eraGuess: number | null; tagSource: "" | "ai" | "rule" }
/** 依出生年代（10 到 30 歲的回憶高峰）推薦的歌與照片 */
export interface Recommendations { decades: number[]; ages: string; songs: { id: string; title: string; artist: string; decade: number; reason: string }[]; photos: { id: string; reason: string }[] }
export interface Song { id: string; title: string; artist: string; language: string; decade: number; category: string; favorite: boolean; fileId: string | null; playCount: number }
export interface Visit { hospital: string; department: string; room: string; doctor: string; bring: string[] }
export interface ActivityRecord {
  status: (typeof ACTIVITY_STATUSES)[number]; completedAt: string | null; participation: (typeof PARTICIPATION)[number] | null; mood: (typeof MOODS)[number] | null;
  checked: string[]; note: string; updatedBy: "elder" | "family"; updatedAt: string;
}
/** 行事曆的一項活動，連同長者或照護者填的紀錄 */
export interface CalEvent {
  id: string; title: string; type: string; date: string; time: string | null; note: string; place: string | null; visit: Visit | null;
  /** 地點的 Google 地圖連結（家屬貼的優先）；沒有地點時是 null */
  mapUrl: string | null;
  category: (typeof ACTIVITY_CATEGORIES)[number]; bring: string[]; remindMinutes: number; speech: string; record: ActivityRecord | null;
}
export interface CareRecord { id: string; date: string; memory: string; mood: string; sleep: string; medication: string; selfCare: string; note: string; author: string; createdAt: string }
export interface TodayReminder { key: string; kind: OccurrenceView["kind"]; title: string; at: string; detail: string; status: OccurrenceView["status"] | null }
