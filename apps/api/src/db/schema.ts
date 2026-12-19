import { boolean, date, doublePrecision, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import type { ACTIVITY_CATEGORIES, ACTIVITY_STATUSES, LatLng, MOODS, NavStep, OccurrenceView, PARTICIPATION } from "@memo/shared";

/** 每日報告最上面的「今日摘要」 */
export interface DayOverview {
  /** 給家屬看的兩三句話 */
  text: string;
  /** 誰寫的 text：claude、gemini 是 AI 依紀錄寫的；mock 是規則組出來的 */
  provider: "claude" | "gemini" | "mock";
  status: string[];
  did: string[];
  attention: string[];
}
const pk = () => text("id").primaryKey().$defaultFn(() => crypto.randomUUID());
const ts = (name: string) => timestamp(name, { withTimezone: true });
const created = () => ts("created_at").notNull();
const elderId = () => text("elder_id").notNull().references(() => elders.id, { onDelete: "cascade" });

/* ---------- 帳號與人 ---------- */
export const elders = pgTable("elders", {
  id: pk(),
  /** 機器人與長者的配對碼，登入畫面用它知道要驗誰的密碼 */
  deviceCode: text("device_code").notNull().unique(),
  name: text("name").notNull(),
  nickname: text("nickname").notNull(),
  birthYear: integer("birth_year").notNull(),
  birthplace: text("birthplace").notNull(),
  schools: jsonb("schools").$type<{ name: string; era: string }[]>().notNull(),
  occupation: text("occupation").notNull(),
  languages: jsonb("languages").$type<("國語" | "台語" | "客語")[]>().notNull(),
  interests: jsonb("interests").$type<string[]>().notNull(),
  sensitiveTopics: jsonb("sensitive_topics").$type<string[]>().notNull(),
  bufferMinutes: integer("buffer_minutes").notNull().default(10),
  walkPaceFactor: doublePrecision("walk_pace_factor").notNull().default(1.3),
  locationRetentionDays: integer("location_retention_days").notNull().default(30),
  pinHash: text("pin_hash").notNull(),
  pinFails: integer("pin_fails").notNull().default(0),
  pinLockedUntil: ts("pin_locked_until"),
});

export const users = pgTable("users", {
  id: pk(),
  elderId: elderId(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name").notNull(),
  role: text("role").$type<"family" | "caregiver">().notNull(),
  /** 法定代理人才能代替長者同意或撤回隱私授權 */
  isLegalGuardian: boolean("is_legal_guardian").notNull().default(false),
});

export const sessions = pgTable("sessions", {
  /** 只存 token 的雜湊 */
  tokenHash: text("token_hash").primaryKey(),
  kind: text("kind").$type<"elder" | "family">().notNull(),
  elderId: elderId(),
  userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
  expiresAt: ts("expires_at").notNull(),
});

export const familyMembers = pgTable("family_members", {
  id: pk(),
  elderId: elderId(),
  name: text("name").notNull(),
  relation: text("relation").notNull(),
  phone: text("phone").notNull(),
  email: text("email").notNull(),
  lineUserId: text("line_user_id").notNull(),
  isCaregiver: boolean("is_caregiver").notNull(),
  channels: jsonb("channels").$type<("inapp" | "sms" | "line" | "email")[]>().notNull(),
});

/* ---------- 懷舊 ---------- */
export const files = pgTable("files", {
  id: pk(),
  elderId: elderId(),
  key: text("key").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  /** 原檔雜湊，用來證明歷史照片從未被改動 */
  sha256: text("sha256").notNull(),
  createdAt: created(),
});

export const materials = pgTable("materials", {
  id: pk(),
  elderId: elderId(),
  fileId: text("file_id").notNull().references(() => files.id),
  media: text("media").$type<"photo" | "video" | "audio">().notNull(),
  title: text("title").notNull(),
  category: text("category").$type<"childhood" | "school" | "work" | "family" | "hometown" | "festival">().notNull(),
  era: text("era").notNull(),
  place: text("place").notNull(),
  people: text("people").notNull(),
  source: text("source").notNull(),
  story: text("story").notNull(),
  /** 時光隧道：同一個地方的「後來」 */
  pairedNowId: text("paired_now_id"),
  /** 自動標籤（場景、物品、氣氛）。tagSource：ai 是看圖產生，rule 是從說明文字推得，空字串是還沒標 */
  tags: jsonb("tags").$type<string[]>().notNull().default([]),
  /** 照片看起來的年代，例如 1960；只用來推薦，不當成事實念給長者聽 */
  eraGuess: integer("era_guess"),
  tagSource: text("tag_source").$type<"" | "ai" | "rule">().notNull().default(""),
  createdAt: created(),
});

export const songs = pgTable("songs", {
  id: pk(),
  elderId: elderId(),
  title: text("title").notNull(),
  artist: text("artist").notNull(),
  language: text("language").notNull(),
  decade: integer("decade").notNull(),
  category: text("category").notNull(),
  favorite: boolean("favorite").notNull().default(false),
  /** 家屬上傳的音檔；null 代表由 MusicAdapter 提供 */
  fileId: text("file_id").references(() => files.id),
  playCount: integer("play_count").notNull().default(0),
});

export const playlists = pgTable("playlists", {
  id: pk(),
  elderId: elderId(),
  name: text("name").notNull(),
  songIds: jsonb("song_ids").$type<string[]>().notNull(),
});

/* ---------- 地點與行事曆 ---------- */
export const places = pgTable("places", {
  id: pk(),
  elderId: elderId(),
  name: text("name").notNull(),
  type: text("type").$type<"hospital" | "community" | "restaurant" | "friend" | "home" | "other">().notNull(),
  address: text("address").notNull(),
  googlePlaceId: text("google_place_id"),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  geocodedAt: ts("geocoded_at"),
  mode: text("mode").$type<"walk" | "transit" | "family">().notNull(),
  estimatedMinutes: integer("estimated_minutes"),
  directions: jsonb("directions").$type<{ text: string; lat: number | null; lng: number | null }[]>().notNull(),
  note: text("note").notNull(),
  /** 家屬貼的 Google 地圖連結（可以是分享短網址）；空字串時用地址或座標組出連結 */
  mapUrl: text("map_url").notNull().default(""),
}, (t) => [index("places_elder").on(t.elderId)]);

export const calendarEvents = pgTable("calendar_events", {
  id: pk(),
  elderId: elderId(),
  title: text("title").notNull(),
  type: text("type").$type<"visit" | "community" | "meal" | "friend" | "other">().notNull(),
  date: date("date", { mode: "string" }).notNull(),
  time: text("time"),
  note: text("note").notNull(),
  placeId: text("place_id").references(() => places.id, { onDelete: "set null" }),
  address: text("address"),
  category: text("category").$type<(typeof ACTIVITY_CATEGORIES)[number]>().notNull().default("life"),
  bring: jsonb("bring").$type<string[]>().notNull().default([]),
  remindMinutes: integer("remind_minutes").notNull().default(5),
  speech: text("speech").notNull().default(""),
}, (t) => [index("events_elder_date").on(t.elderId, t.date)]);

/** 每個活動一筆，沒有紀錄就是「尚未開始」。心情與參與程度只由長者或照護者填寫，不由 AI 推測 */
export const activityLogs = pgTable("activity_logs", {
  id: pk(),
  elderId: elderId(),
  eventId: text("event_id").notNull().references(() => calendarEvents.id, { onDelete: "cascade" }),
  status: text("status").$type<(typeof ACTIVITY_STATUSES)[number]>().notNull(),
  completedAt: ts("completed_at"),
  /** 「稍後提醒」要再叫的時間 */
  remindAt: ts("remind_at"),
  participation: text("participation").$type<(typeof PARTICIPATION)[number]>(),
  mood: text("mood").$type<(typeof MOODS)[number]>(),
  /** 出門物品清單打勾的項目 */
  checked: jsonb("checked").$type<string[]>().notNull().default([]),
  note: text("note").notNull().default(""),
  updatedBy: text("updated_by").$type<"elder" | "family">().notNull(),
  updatedAt: ts("updated_at").notNull(),
}, (t) => [uniqueIndex("activity_logs_event").on(t.eventId), index("activity_logs_elder").on(t.elderId)]);

/** 照護紀錄：記憶、情緒、睡眠、用藥、生活自理，回診時給醫師參考 */
export const careRecords = pgTable("care_records", {
  id: pk(),
  elderId: elderId(),
  date: date("date", { mode: "string" }).notNull(),
  memory: text("memory").notNull(),
  mood: text("mood").notNull(),
  sleep: text("sleep").notNull(),
  medication: text("medication").notNull(),
  selfCare: text("self_care").notNull(),
  note: text("note").notNull(),
  author: text("author").notNull(),
  createdAt: created(),
}, (t) => [index("care_records_elder_date").on(t.elderId, t.date)]);

export const visitInfos = pgTable("visit_infos", {
  eventId: text("event_id").primaryKey().references(() => calendarEvents.id, { onDelete: "cascade" }),
  hospital: text("hospital").notNull(),
  department: text("department").notNull(),
  room: text("room").notNull(),
  doctor: text("doctor").notNull(),
  bring: jsonb("bring").$type<string[]>().notNull(),
});

/* ---------- 提醒 ---------- */
export const reminders = pgTable("reminders", {
  id: pk(),
  elderId: elderId(),
  kind: text("kind").$type<"medication" | "meal" | "water" | "other">().notNull(),
  title: text("title").notNull(),
  time: text("time").notNull(),
  weekdays: jsonb("weekdays").$type<number[]>().notNull(),
  detail: text("detail").notNull(),
  prepMinutes: integer("prep_minutes").notNull(),
  enabled: boolean("enabled").notNull(),
});

/** 每一次「該提醒了」都是一列。dedupe_key 唯一，重開機或多台主機都不會重複叫人。 */
export const occurrences = pgTable("reminder_occurrences", {
  id: pk(),
  elderId: elderId(),
  dedupeKey: text("dedupe_key").notNull(),
  kind: text("kind").$type<OccurrenceView["kind"]>().notNull(),
  refId: text("ref_id"),
  title: text("title").notNull(),
  speech: text("speech").notNull(),
  lines: jsonb("lines").$type<{ label: string; value: string }[]>().notNull(),
  needsResponse: boolean("needs_response").notNull(),
  priority: integer("priority").notNull(),
  status: text("status").$type<OccurrenceView["status"]>().notNull(),
  scheduledFor: ts("scheduled_for").notNull(),
  firedAt: ts("fired_at"),
  respondedAt: ts("responded_at"),
  transcript: text("transcript").notNull().default(""),
  via: text("via"),
}, (t) => [uniqueIndex("occurrence_dedupe").on(t.elderId, t.dedupeKey), index("occurrence_status").on(t.elderId, t.status)]);

const logColumns = () => ({
  id: pk(),
  elderId: elderId(),
  occurrenceId: text("occurrence_id"),
  title: text("title").notNull(),
  status: text("status").$type<"done" | "later" | "unsure" | "no_response">().notNull(),
  createdAt: created(),
});
export const medicationLogs = pgTable("medication_logs", logColumns());
export const mealLogs = pgTable("meal_logs", logColumns());

/* ---------- 出行 ---------- */
export const routePlans = pgTable("route_plans", {
  id: pk(),
  elderId: elderId(),
  eventId: text("event_id").notNull().references(() => calendarEvents.id, { onDelete: "cascade" }),
  date: date("date", { mode: "string" }).notNull(),
  destinationName: text("destination_name").notNull(),
  destination: jsonb("destination").$type<LatLng | null>(),
  address: text("address").notNull(),
  mode: text("mode").$type<"walk" | "transit" | "family">().notNull(),
  /** 沒有固定時間的行程為 null，此時也沒有建議出發時間 */
  eventAt: ts("event_at"),
  minutes: integer("minutes").notNull(),
  bufferMinutes: integer("buffer_minutes").notNull(),
  source: text("source").$type<"maps" | "family" | "distance" | "default">().notNull(),
  departAt: ts("depart_at"),
  summary: text("summary").notNull(),
  steps: jsonb("steps").$type<NavStep[]>().notNull(),
  path: jsonb("path").$type<LatLng[]>().notNull(),
  warnings: jsonb("warnings").$type<string[]>().notNull(),
  cachedAt: ts("cached_at").notNull(),
}, (t) => [uniqueIndex("route_plan_event").on(t.eventId)]);

export const trips = pgTable("trips", {
  id: pk(),
  elderId: elderId(),
  eventId: text("event_id"),
  placeId: text("place_id"),
  destinationName: text("destination_name").notNull(),
  destination: jsonb("destination").$type<LatLng | null>(),
  address: text("address").notNull(),
  mode: text("mode").$type<"walk" | "transit" | "family">().notNull(),
  status: text("status").$type<"awaiting_confirm" | "navigating" | "arrived" | "stopped">().notNull(),
  steps: jsonb("steps").$type<NavStep[]>().notNull(),
  path: jsonb("path").$type<LatLng[]>().notNull(),
  warnings: jsonb("warnings").$type<string[]>().notNull(),
  minutes: integer("minutes"),
  currentStep: integer("current_step").notNull().default(0),
  replans: integer("replans").notNull().default(0),
  lastReplanAt: ts("last_replan_at"),
  startedAt: ts("started_at"),
  endedAt: ts("ended_at"),
  createdAt: created(),
});

export const tripLogs = pgTable("trip_logs", {
  id: pk(),
  elderId: elderId(),
  tripId: text("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  type: text("type").$type<"departed" | "arrived" | "lost" | "off_route" | "replanned" | "replan_failed" | "stopped">().notNull(),
  detail: text("detail").notNull(),
  createdAt: created(),
});

/** 只在導航期間寫入，依長者設定的天數自動刪除 */
export const locationPoints = pgTable("location_points", {
  id: pk(),
  elderId: elderId(),
  tripId: text("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  accuracy: doublePrecision("accuracy").notNull(),
  createdAt: created(),
}, (t) => [index("location_trip").on(t.tripId, t.createdAt)]);

export const mapsCache = pgTable("maps_cache", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  expiresAt: ts("expires_at").notNull(),
});
export const mapsUsage = pgTable("maps_usage", {
  id: pk(),
  date: date("date", { mode: "string" }).notNull(),
  sku: text("sku").notNull(),
  costUsd: doublePrecision("cost_usd").notNull(),
}, (t) => [index("maps_usage_date").on(t.date)]);

/* ---------- 心情、健康、照片、聊天 ---------- */
export const moodLogs = pgTable("mood_logs", {
  id: pk(),
  elderId: elderId(),
  mood: text("mood").$type<"great" | "good" | "okay" | "sad" | "upset">().notNull(),
  note: text("note").notNull(),
  reply: text("reply").notNull(),
  createdAt: created(),
});
export const photoRecords = pgTable("photo_records", {
  id: pk(),
  elderId: elderId(),
  fileId: text("file_id").notNull().references(() => files.id),
  createdAt: created(),
});
export const healthReports = pgTable("health_self_reports", {
  id: pk(),
  elderId: elderId(),
  photoId: text("photo_id").references(() => photoRecords.id, { onDelete: "set null" }),
  activity: text("activity").notNull(),
  feeling: text("feeling").notNull(),
  createdAt: created(),
});
/** 聊天進行中才保留原文，結束時一律清空 turns */
export const chats = pgTable("chats", {
  id: pk(),
  elderId: elderId(),
  language: text("language").$type<"國語" | "台語" | "客語">().notNull(),
  turns: jsonb("turns").$type<{ role: "user" | "assistant"; text: string }[]>().notNull(),
  turnCount: integer("turn_count").notNull().default(0),
  /** 有量到說話時間的句子：字數與毫秒，用來算語速 */
  speechChars: integer("speech_chars").notNull().default(0),
  speechMs: integer("speech_ms").notNull().default(0),
  /** 聊天時聽到咳嗽幾次、長者說自己嗆到幾次、連續咳嗽問了沒回應幾次。只存次數，不存聲音 */
  coughs: integer("coughs").notNull().default(0),
  chokes: integer("chokes").notNull().default(0),
  coughNoAnswer: integer("cough_no_answer").notNull().default(0),
  startedAt: ts("started_at").notNull(),
  lastActiveAt: ts("last_active_at").notNull(),
  endedAt: ts("ended_at"),
});
/**
 * 每段聊天結束時算好的數字，原文已經刪掉。只存數字，用來畫認知變化趨勢；不是診斷。
 * 保存一年（聊天紀錄本身只保存 30 天）。
 */
export const chatMetrics = pgTable("chat_metrics", {
  id: pk(),
  elderId: elderId(),
  date: date("date", { mode: "string" }).notNull(),
  /** 長者說了幾句 */
  utterances: integer("utterances").notNull(),
  /** 長者說的總字數（不含標點） */
  chars: integer("chars").notNull(),
  /** 詞彙豐富度：每 50 字裡平均有幾個不同的字，0–1 */
  richness: doublePrecision("richness").notNull(),
  /** 重複敘事：和先前說過的句子幾乎一樣的句子比例，0–1 */
  repeatRatio: doublePrecision("repeat_ratio").notNull(),
  /** 語速（字／分鐘）；沒有量到說話時間時為 null */
  charsPerMinute: doublePrecision("chars_per_minute"),
  createdAt: created(),
});

export const chatSummaries = pgTable("chat_summaries", {
  id: pk(),
  elderId: elderId(),
  chatId: text("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
  consentId: text("consent_id").notNull(),
  summary: text("summary").notNull(),
  provider: text("provider").notNull(),
  createdAt: created(),
});

/* ---------- 求助與通知 ---------- */
export const sosEvents = pgTable("sos_events", {
  id: pk(),
  elderId: elderId(),
  kind: text("kind").$type<"unwell" | "fall" | "need_family" | "call_119" | "lost" | "share_location">().notNull(),
  position: jsonb("position").$type<LatLng | null>(),
  tripId: text("trip_id"),
  detail: text("detail").notNull(),
  createdAt: created(),
});
export const notifications = pgTable("notifications", {
  id: pk(),
  elderId: elderId(),
  memberId: text("member_id"),
  recipient: text("recipient").notNull(),
  channel: text("channel").$type<"inapp" | "sms" | "line" | "email">().notNull(),
  severity: text("severity").$type<"info" | "warning" | "urgent">().notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  refType: text("ref_type").notNull(),
  refId: text("ref_id"),
  status: text("status").$type<"sending" | "sent" | "failed">().notNull(),
  simulated: boolean("simulated").notNull(),
  error: text("error"),
  createdAt: created(),
}, (t) => [index("notifications_ref").on(t.refType, t.refId)]);

/* ---------- 機器人、報告、同意、稽核 ---------- */
export const deviceStatus = pgTable("device_status", {
  elderId: text("elder_id").primaryKey().references(() => elders.id, { onDelete: "cascade" }),
  battery: integer("battery").notNull(),
  dock: text("dock").$type<"undocked" | "returning" | "charging" | "failed">().notNull(),
  updatedAt: ts("updated_at").notNull(),
});
export const deviceLogs = pgTable("device_logs", {
  id: pk(),
  elderId: elderId(),
  battery: integer("battery").notNull(),
  message: text("message").notNull(),
  createdAt: created(),
});
export const dailyReports = pgTable("daily_reports", {
  id: pk(),
  elderId: elderId(),
  date: date("date", { mode: "string" }).notNull(),
  sections: jsonb("sections").$type<{ title: string; items: string[] }[]>().notNull(),
  /** 今日摘要：狀況、做了什麼、要留意的事，加上一段給家屬看的短文 */
  overview: jsonb("overview").$type<DayOverview>(),
  createdAt: created(),
}, (t) => [uniqueIndex("daily_report_day").on(t.elderId, t.date)]);
/** 只新增不修改；每個 scope 以最後一筆為準 */
export const consentRecords = pgTable("consent_records", {
  id: pk(),
  elderId: elderId(),
  scope: text("scope").$type<"chat_summary" | "live_location" | "photo_share">().notNull(),
  granted: boolean("granted").notNull(),
  grantedBy: text("granted_by").$type<"elder" | "guardian">().notNull(),
  userId: text("user_id"),
  createdAt: created(),
});
export const auditLogs = pgTable("audit_logs", {
  id: pk(),
  elderId: elderId(),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  target: text("target").notNull(),
  createdAt: created(),
});
/** 互動統計：只記次數與類型，不記內容 */
export const interactionLogs = pgTable("interaction_logs", {
  id: pk(),
  elderId: elderId(),
  type: text("type").$type<"chat" | "memory" | "song" | "voice_destination">().notNull(),
  detail: text("detail").notNull(),
  createdAt: created(),
});

/** 排程器上次執行到哪裡，重開機後用來找出錯過的提醒 */
export const systemState = pgTable("system_state", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
