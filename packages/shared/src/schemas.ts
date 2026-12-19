import { z } from "zod";

/* ---------- 基本型別 ---------- */
const id = z.string().min(1).max(64);
const text = (max = 200) => z.string().trim().max(max);
const required = (max = 200) => z.string().trim().min(1, "這一欄要填").max(max);
export const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式是 YYYY-MM-DD");
export const TimeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "時間格式是 HH:MM");
export const LatLngSchema = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });

export const PLACE_TYPES = ["hospital", "community", "restaurant", "friend", "home", "other"] as const;
export const TRAVEL_MODES = ["walk", "transit", "family"] as const;
export const MOODS = ["great", "good", "okay", "sad", "upset"] as const;
export const MATERIAL_CATEGORIES = ["childhood", "school", "work", "family", "hometown", "festival"] as const;
export const CONSENT_SCOPES = ["chat_summary", "live_location", "photo_share"] as const;
export const SOS_KINDS = ["unwell", "fall", "need_family", "call_119", "lost", "share_location"] as const;
export const CHANNELS = ["inapp", "sms", "line", "email"] as const;
export const LANGUAGES = ["國語", "台語", "客語"] as const;
export type Language = (typeof LANGUAGES)[number];
/** 活動分類：醫療、認知、懷舊、肢體、社交、家庭、生活、節慶 */
export const ACTIVITY_CATEGORIES = ["medical", "cognitive", "nostalgia", "physical", "social", "family", "life", "festival"] as const;
/** 活動紀錄狀態。pending 是「尚未開始」 */
export const ACTIVITY_STATUSES = ["pending", "done", "postponed", "skipped"] as const;
export const PARTICIPATION = ["full", "some", "little"] as const;

/* ---------- 登入 ---------- */
export const FamilyLogin = z.object({ email: z.email("Email 格式不對"), password: z.string().min(1).max(200) });
export const PinLogin = z.object({ deviceCode: required(64), pin: z.string().regex(/^\d{4,6}$/, "密碼是 4 到 6 個數字") });
export const FaceDemoLogin = z.object({ deviceCode: required(64) });
export const ResetPin = z.object({ pin: z.string().regex(/^\d{4,6}$/, "密碼是 4 到 6 個數字") });

/* ---------- 長者資料 ---------- */
export const ElderProfileInput = z.object({
  name: required(40),
  nickname: required(20),
  birthYear: z.number().int().min(1900).max(2000),
  birthplace: text(80),
  schools: z.array(z.object({ name: required(80), era: text(40) })).max(10),
  occupation: text(120),
  languages: z.array(z.enum(LANGUAGES)).min(1),
  interests: z.array(required(40)).max(20),
  sensitiveTopics: z.array(required(80)).max(30),
  bufferMinutes: z.number().int().min(0).max(120),
  walkPaceFactor: z.number().min(1).max(3),
  locationRetentionDays: z.number().int().min(1).max(365),
});
export type ElderProfileInput = z.infer<typeof ElderProfileInput>;

export const FamilyMemberInput = z.object({
  name: required(40),
  relation: required(20),
  phone: text(30),
  email: z.union([z.email("Email 格式不對"), z.literal("")]),
  lineUserId: text(64),
  isCaregiver: z.boolean(),
  channels: z.array(z.enum(CHANNELS)),
});
export type FamilyMemberInput = z.infer<typeof FamilyMemberInput>;

/* ---------- 地點與行事曆 ---------- */
export const DirectionStep = z.object({ text: required(120), lat: z.number().nullable(), lng: z.number().nullable() });
export const PlaceInput = z.object({
  name: required(60),
  type: z.enum(PLACE_TYPES),
  address: required(200),
  googlePlaceId: text(300).nullable(),
  lat: z.number().min(-90).max(90).nullable(),
  lng: z.number().min(-180).max(180).nullable(),
  mode: z.enum(TRAVEL_MODES),
  estimatedMinutes: z.number().int().min(1).max(600).nullable(),
  directions: z.array(DirectionStep).max(30),
  note: text(300),
  /** 只收 https 連結，避免把 javascript: 之類的網址放進按鈕 */
  mapUrl: text(500).refine((u) => u === "" || /^https:\/\/\S+$/.test(u), "請貼 https:// 開頭的 Google 地圖連結").default(""),
});
export type PlaceInput = z.infer<typeof PlaceInput>;

export const VisitDetail = z.object({
  hospital: required(80),
  department: text(60),
  room: text(40),
  doctor: text(40),
  bring: z.array(required(40)).max(20),
});
export const CalendarEventInput = z
  .object({
    title: required(80),
    type: z.enum(["visit", "community", "meal", "friend", "other"]),
    date: DateStr,
    time: TimeStr.nullable(),
    note: text(300),
    placeId: id.nullable(),
    address: text(200).nullable(),
    visit: VisitDetail.nullable(),
    category: z.enum(ACTIVITY_CATEGORIES).default("life"),
    /** 要帶的東西；回診的物品放在 visit.bring */
    bring: z.array(required(40)).max(20).default([]),
    /** 開始前幾分鐘提醒 */
    remindMinutes: z.number().int().min(0).max(240).default(5),
    /** 自訂提醒語音，空白就用分類的說法 */
    speech: text(200).default(""),
  })
  .refine((e) => e.type !== "visit" || (e.visit !== null && e.time !== null), {
    message: "回診要填醫院和時間",
    path: ["visit"],
  });
export type CalendarEventInput = z.infer<typeof CalendarEventInput>;

/** 長者在活動卡片上按的：完成、稍後提醒、不參加，以及自己填的心情與參與程度 */
export const ActivityAction = z.object({
  /** pending 是按錯時改回「尚未開始」 */
  status: z.enum(ACTIVITY_STATUSES).optional(),
  participation: z.enum(PARTICIPATION).nullable().optional(),
  mood: z.enum(MOODS).nullable().optional(),
  checked: z.array(required(40)).max(20).optional(),
});
/** 照護者修改活動紀錄 */
export const ActivityRecordInput = z.object({
  status: z.enum(ACTIVITY_STATUSES),
  participation: z.enum(PARTICIPATION).nullable(),
  mood: z.enum(MOODS).nullable(),
  note: text(500),
});
/** 照護紀錄：回診時給醫師參考 */
export const CareRecordInput = z
  .object({ date: DateStr, memory: text(300), mood: text(300), sleep: text(300), medication: text(300), selfCare: text(300), note: text(500) })
  .refine((r) => [r.memory, r.mood, r.sleep, r.medication, r.selfCare, r.note].some(Boolean), { message: "至少寫一項", path: ["note"] });
export type CareRecordInput = z.infer<typeof CareRecordInput>;
export type ActivityRecordInput = z.infer<typeof ActivityRecordInput>;

/* ---------- 提醒 ---------- */
export const ReminderInput = z.object({
  kind: z.enum(["medication", "meal", "water", "other"]),
  title: required(60),
  time: TimeStr,
  weekdays: z.array(z.number().int().min(0).max(6)).min(1, "至少選一天"),
  detail: text(200),
  prepMinutes: z.number().int().min(0).max(120),
  enabled: z.boolean(),
});
export type ReminderInput = z.infer<typeof ReminderInput>;

/** 家屬按「加入喝水提醒」時的預設時間：避開三餐，傍晚之後不排，減少半夜起來上廁所 */
export const WATER_TIMES = ["09:30", "11:00", "14:00", "15:30", "17:00"] as const;

export const RespondInput = z.object({
  intent: z.enum(["done", "later", "unsure", "ack", "companion", "shown"]),
  transcript: text(200).default(""),
  via: z.enum(["voice", "button", "system"]),
});

/* ---------- 素材與歌曲 ---------- */
export const MaterialInput = z.object({
  title: required(80),
  category: z.enum(MATERIAL_CATEGORIES),
  era: text(40),
  place: text(80),
  people: text(120),
  source: text(120),
  story: text(500),
  pairedNowId: id.nullable(),
});
export type MaterialInput = z.infer<typeof MaterialInput>;
export const SongInput = z.object({
  title: required(80),
  artist: text(60),
  language: text(10),
  decade: z.number().int().min(1900).max(2030),
  category: text(20),
});
export type SongInput = z.infer<typeof SongInput>;

/* ---------- 長者端動作 ---------- */
export const ChatStart = z.object({ language: z.enum(LANGUAGES) });
/** 聊天時聽到的咳嗽。只有次數，不含聲音。choke：米莫問「是嗆到了嗎」之後的回答 */
export const CoughInput = z.object({ coughs: z.number().int().min(0).max(20).default(0), choke: z.enum(["yes", "no_answer"]).optional() });
/** speechMs：這句話說了多久（毫秒），量得到時才送，用來算語速 */
export const ChatMessage = z.object({ text: required(500), speechMs: z.number().int().min(0).max(120_000).optional() });
export const MoodInput = z.object({ mood: z.enum(MOODS), note: text(300).default("") });
export const HealthReportInput = z.object({ activity: text(300), feeling: text(300), photoId: id.nullable() });
export const SosInput = z.object({
  kind: z.enum(SOS_KINDS),
  position: LatLngSchema.nullable().default(null),
  tripId: id.nullable().default(null),
});
export const ConsentInput = z.object({ scope: z.enum(CONSENT_SCOPES), granted: z.boolean() });

export const DestinationAsk = z.object({ text: required(200) });
export const TripCreate = z.object({
  target: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("place"), placeId: id }),
    z.object({ kind: z.literal("event"), eventId: id }),
    z.object({ kind: z.literal("search"), name: required(120), address: text(200), lat: z.number(), lng: z.number() }),
  ]),
});
export const TripStart = z.object({ position: LatLngSchema.nullable() });
export const TripPosition = LatLngSchema.extend({ accuracy: z.number().min(0).max(100_000), step: z.number().int().min(0) });
export const TripFinish = z.object({ reason: z.enum(["arrived", "stopped"]), position: LatLngSchema.nullable() });
export const LatLngOnly = LatLngSchema;

/* ---------- 即時事件 ---------- */
export interface OccurrenceView {
  id: string;
  kind: "medication" | "medication_prep" | "meal" | "water" | "visit" | "event_soon" | "photo_ask" | "departure" | "daily_brief" | "other";
  title: string;
  speech: string;
  lines: { label: string; value: string }[];
  needsResponse: boolean;
  status: "queued" | "pending" | "done" | "later" | "unsure" | "companion" | "no_response";
  scheduledFor: string;
  firedAt: string | null;
  refId: string | null;
}
export type ServerEvent =
  | { type: "occurrence"; occurrence: OccurrenceView }
  | { type: "occurrence.closed"; id: string; status: OccurrenceView["status"] }
  | { type: "changed"; topics: string[] }
  | { type: "say"; text: string }
  | { type: "clock"; now: string }
  | { type: "alert"; title: string; body: string };
