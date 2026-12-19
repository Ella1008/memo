import type { ACTIVITY_CATEGORIES, ACTIVITY_STATUSES, CHANNELS, CONSENT_SCOPES, MATERIAL_CATEGORIES, MOODS, PARTICIPATION, PLACE_TYPES, SOS_KINDS, TRAVEL_MODES } from "./schemas.ts";

export const PLACE_TYPE_LABEL: Record<(typeof PLACE_TYPES)[number], string> = {
  hospital: "醫院", community: "社區活動", restaurant: "吃飯", friend: "朋友", home: "住家", other: "其他",
};
export const MODE_LABEL: Record<(typeof TRAVEL_MODES)[number], string> = {
  walk: "走路", transit: "搭車", family: "家人接送",
};
export const MOOD_LABEL: Record<(typeof MOODS)[number], string> = {
  great: "很開心", good: "還不錯", okay: "普通", sad: "有點難過", upset: "心裡悶悶的",
};
export const MOOD_FACE: Record<(typeof MOODS)[number], string> = {
  great: "😄", good: "🙂", okay: "😐", sad: "😢", upset: "😣",
};
export const CATEGORY_LABEL: Record<(typeof MATERIAL_CATEGORIES)[number], string> = {
  childhood: "小時候", school: "學生時代", work: "工作的日子", family: "家人團圓", hometown: "老街故鄉", festival: "過年過節",
};
export const CONSENT_LABEL: Record<(typeof CONSENT_SCOPES)[number], { title: string; body: string }> = {
  chat_summary: { title: "把聊天重點給家人看", body: "米莫會寫一小段重點給家人，也會說您聊天時咳嗽、嗆到幾次。原文和聲音都不會留下來。" },
  live_location: { title: "帶路時讓家人看到我在哪裡", body: "只有米莫帶路的時候，家人才看得到您的位置。隨時可以關掉。" },
  photo_share: { title: "讓家人看我拍的照片", body: "您拍的照片會加密收好，家人可以在後台看到。" },
};
export const SOS_LABEL: Record<(typeof SOS_KINDS)[number], string> = {
  unwell: "我不舒服", fall: "我跌倒了", need_family: "請家人來", call_119: "打 119", lost: "我迷路了", share_location: "告訴家人我在哪裡",
};
export const CHANNEL_LABEL: Record<(typeof CHANNELS)[number], string> = {
  inapp: "後台通知", sms: "簡訊", line: "LINE", email: "Email",
};
export const ACTIVITY_CATEGORY_LABEL: Record<(typeof ACTIVITY_CATEGORIES)[number], string> = {
  medical: "醫療", cognitive: "認知", nostalgia: "懷舊", physical: "肢體", social: "社交", family: "家庭", life: "生活", festival: "節慶",
};
export const ACTIVITY_STATUS_LABEL: Record<(typeof ACTIVITY_STATUSES)[number], string> = {
  pending: "尚未開始", done: "已完成", postponed: "已延後", skipped: "未參加",
};
export const PARTICIPATION_LABEL: Record<(typeof PARTICIPATION)[number], string> = {
  full: "全程參與", some: "參與一部分", little: "只參與一點",
};
export const MEAL_WORD = { breakfast: "早餐", lunch: "午餐", dinner: "晚餐" } as const;

/** 家屬後台可以匯出的去識別化資料 */
export const EXPORT_DATASETS = {
  profile: "長者基本資料",
  reports: "每日報告與今日摘要",
  activities: "行事曆活動參與",
  moods: "心情紀錄",
  health: "健康回報",
  chats: "聊天次數與聊天重點",
  cognition: "對話量化指標（認知趨勢）",
} as const;
export type ExportDataset = keyof typeof EXPORT_DATASETS;
