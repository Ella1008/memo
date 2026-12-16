/**
 * 展示行事曆（2026/12–2027/3）上要標示的日子。
 * off：放假的日子（國定假日與連假），日期用紅色；其他是節慶或節氣，只加節日圖示，不標成放假。
 */
export interface DayMark { name: string; off: boolean }

export const DAY_MARKS: Record<string, DayMark> = {
  "2026-12-07": { name: "大雪", off: false },
  "2026-12-22": { name: "冬至", off: false },
  "2026-12-24": { name: "平安夜", off: false },
  "2026-12-25": { name: "聖誕節、行憲紀念日", off: true },
  "2026-12-26": { name: "行憲紀念日連假", off: true },
  "2026-12-27": { name: "行憲紀念日連假", off: true },
  "2026-12-31": { name: "跨年夜", off: false },
  "2027-01-01": { name: "元旦", off: true },
  "2027-02-04": { name: "春節連假", off: true },
  "2027-02-05": { name: "除夕", off: true },
  "2027-02-06": { name: "初一", off: true },
  "2027-02-07": { name: "初二", off: true },
  "2027-02-08": { name: "初三", off: true },
  "2027-02-09": { name: "初四・春節連假", off: true },
  "2027-02-10": { name: "初五・春節連假", off: true },
  "2027-02-20": { name: "元宵節", off: false },
  "2027-02-28": { name: "和平紀念日", off: true },
};

export const dayMark = (date: string): DayMark | null => DAY_MARKS[date] ?? null;
