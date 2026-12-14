import { MINUTE } from "./time.ts";

export type TravelMode = "walk" | "transit" | "family";
export type DurationSource = "maps" | "family" | "distance" | "default";

/** 完全沒有任何資料時的保守預設 */
export const DEFAULT_TRAVEL_MINUTES = 30;
const ELDER_METERS_PER_MINUTE = 45; // 約 2.7 公里／小時
const DETOUR = 1.35; // 直線距離換算成實際路程

export interface DurationInput {
  mode: TravelMode;
  /** 地圖服務給的分鐘數；呼叫失敗時為 null */
  mapsMinutes: number | null;
  /** 家屬在「常去地點」填的預估分鐘 */
  familyMinutes: number | null;
  /** 直線距離，用於地圖失敗時的粗估 */
  straightMeters: number | null;
  /** 長者步速係數，1.3 代表比一般人多花三成時間 */
  walkPaceFactor: number;
}

/** 決定「預估需要幾分鐘」。原則：寧可早一點出門。 */
export function estimateMinutes(i: DurationInput): { minutes: number; source: DurationSource } {
  const family = i.familyMinutes && i.familyMinutes > 0 ? i.familyMinutes : null;
  if (i.mapsMinutes !== null && Number.isFinite(i.mapsMinutes)) {
    const maps = Math.max(1, Math.ceil(i.mapsMinutes * (i.mode === "walk" ? i.walkPaceFactor : 1)));
    // 大眾運輸的即時班次比家屬的印象準；走路與接送則取較長的
    if (i.mode !== "transit" && family !== null && family > maps) return { minutes: family, source: "family" };
    return { minutes: maps, source: "maps" };
  }
  if (family !== null) return { minutes: family, source: "family" };
  if (i.straightMeters !== null) {
    const road = i.straightMeters * DETOUR;
    const minutes =
      i.mode === "walk" ? road / ELDER_METERS_PER_MINUTE
      : i.mode === "transit" ? 15 + road / 250
      : 5 + road / 400;
    return { minutes: Math.max(5, Math.ceil(minutes)), source: "distance" };
  }
  return { minutes: DEFAULT_TRAVEL_MINUTES, source: "default" };
}

/** 建議出發時間 ＝ 事件時間 − 預估行程時間 − 緩衝時間。
 * 往前取到 5 分鐘的整數（14:41 → 14:40），長者比較好記，也只會提早、不會遲到。 */
export function suggestDeparture(eventAt: Date, travelMinutes: number, bufferMinutes: number): Date {
  const t = eventAt.getTime() - (Math.max(0, travelMinutes) + Math.max(0, bufferMinutes)) * MINUTE;
  const step = 5 * MINUTE;
  return new Date(Math.floor(t / step) * step);
}
