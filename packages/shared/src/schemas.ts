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
  })
  .refine((e) => e.type !== "visit" || (e.visit !== null && e.time !== null), {
    message: "回診要填醫院和時間",
    path: ["visit"],
  });
export type CalendarEventInput = z.infer<typeof CalendarEventInput>;

/* ---------- 提醒 ---------- */
export const ReminderInput = z.object({
  kind: z.enum(["medication", "meal", "other"]),
  title: required(60),
  time: TimeStr,
  weekdays: z.array(z.number().int().min(0).max(6)).min(1, "至少選一天"),
  detail: text(200),
  prepMinutes: z.number().int().min(0).max(120),
  enabled: z.boolean(),
});
export type ReminderInput = z.infer<typeof ReminderInput>;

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
export const ChatMessage = z.object({ text: required(500) });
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
  kind: "medication" | "medication_prep" | "meal" | "visit" | "event_soon" | "departure" | "daily_brief" | "other";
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
