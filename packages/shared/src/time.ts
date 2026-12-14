/** 台灣時間工具。台灣固定 UTC+8、沒有日光節約時間，所以可以直接位移計算。 */
const OFFSET_MS = 8 * 3600_000;
export const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;

const pad = (n: number) => String(n).padStart(2, "0");

/** 2026-01-05（台灣日期） */
export function twDate(at: Date | number): string {
  const d = new Date(Number(at) + OFFSET_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** 09:30（台灣時間） */
export function twTime(at: Date | number): string {
  const d = new Date(Number(at) + OFFSET_MS);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function twTimeSeconds(at: Date | number): string {
  return `${twTime(at)}:${pad(new Date(Number(at)).getUTCSeconds())}`;
}

/** 把台灣的日期與時間變成絕對時間 */
export function twDateTime(date: string, time: string): Date {
  return new Date(`${date}T${time}:00+08:00`);
}

export function addDays(date: string, days: number): string {
  return twDate(twDateTime(date, "12:00").getTime() + days * DAY);
}

/** 0 = 星期日 */
export function twWeekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"] as const;

/** 1月5日 星期一 */
export function longDate(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return `${m}月${d}日 星期${WEEKDAYS[twWeekday(date)]}`;
}

/** 長者聽得懂的說法：「早上9點半」「下午2點5分」 */
export function spokenTime(time: string): string {
  const [h = 0, m = 0] = time.split(":").map(Number);
  const period =
    h < 5 ? "凌晨" : h < 11 ? "早上" : h < 13 ? "中午" : h < 18 ? "下午" : "晚上";
  const hour = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${period}${hour}點${m === 0 ? "" : m === 30 ? "半" : `${m}分`}`;
}

export function spokenMinutes(min: number): string {
  if (min < 60) return `${min}分鐘`;
  const h = Math.floor(min / 60);
  const r = min % 60;
  return r === 0 ? `${h}小時` : `${h}小時${r}分鐘`;
}
