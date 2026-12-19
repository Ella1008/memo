import type { ACTIVITY_CATEGORIES, MATERIAL_CATEGORIES } from "./schemas.ts";
import { spokenMinutes, spokenTime } from "./time.ts";

type Category = (typeof ACTIVITY_CATEGORIES)[number];

/** 活動要連到哪個功能。依活動名稱判斷，家屬新增的活動也適用 */
export type ActivityLink =
  | { kind: "memory"; category: (typeof MATERIAL_CATEGORIES)[number] | null; label: string }
  | { kind: "album"; label: string }
  | { kind: "songs"; label: string }
  | { kind: "game"; game: "puzzle" | "match"; label: string };

const LINKS: [RegExp, ActivityLink][] = [
  // 長者自己用「拍照記錄」拍的照片
  [/今年的(家庭|生活)?照片|本月生活照片/, { kind: "album", label: "看我的相簿" }],
  [/童年相簿|童玩照片/, { kind: "memory", category: "childhood", label: "看小時候的照片" }],
  [/學生時代相簿|校園今昔照片|校園生活/, { kind: "memory", category: "school", label: "看學生時代的照片" }],
  [/醫療援助工作相簿|醫療工作相簿|助人的經驗/, { kind: "memory", category: "work", label: "看工作的照片" }],
  [/懷舊街景|故鄉街景|老街|家鄉的?故事/, { kind: "memory", category: "hometown", label: "看老街故鄉" }],
  [/春節照片|元宵節照片|過年過節相簿|聖誕節照片/, { kind: "memory", category: "festival", label: "看過年過節的照片" }],
  [/年輕時的照片|生活照片|選出喜歡的照片/, { kind: "memory", category: null, label: "看回憶照片" }],
  [/歌曲|老歌/, { kind: "songs", label: "聽老歌" }],
  [/拼圖/, { kind: "game", game: "puzzle", label: "玩拼圖" }],
  [/配對|數字遊戲/, { kind: "game", game: "match", label: "玩配對遊戲" }],
  // 聖誕節、冬至、跨年的活動連到「過年過節」（音樂、遊戲在上面先連）
  [/聖誕|平安夜|冬至|湯圓|跨年|迎新年|新年願望/, { kind: "memory", category: "festival", label: "看過年過節的照片" }],
  [/家庭相簿|個人相簿|家庭聚會|全家福/, { kind: "memory", category: "family", label: "看家人的照片" }],
];
export function activityLink(title: string): ActivityLink | null {
  return LINKS.find(([re]) => re.test(title))?.[1] ?? null;
}
export function activityPath(link: ActivityLink): string {
  if (link.kind === "memory") return link.category ? `/elder/memory/${link.category}` : "/elder/memory";
  if (link.kind === "album") return "/elder/album";
  if (link.kind === "songs") return "/elder/songs";
  return `/elder/games/${link.game}`;
}

/** 看診、洗澡、休息這些時候不適合拍照，米莫不會問 */
const NO_PHOTO = /回診|看診|看醫生|醫院|診所|檢查|復健|打針|洗澡|沐浴|洗頭|廁所|更衣|換衣|午睡|睡覺|休息|告別式|喪禮|掃墓/;
export const photoFits = (e: { title: string; category: Category }) => e.category !== "medical" && !NO_PHOTO.test(e.title);

/** 活動提醒要說的話。語氣慢、不催促；家屬寫了自訂語音就照念 */
export function activitySpeech(nick: string, e: { title: string; time: string; category: Category; speech: string; remindMinutes: number }): string {
  if (e.speech) return e.speech;
  const when = e.remindMinutes > 0 ? `再${spokenMinutes(e.remindMinutes)}，${spokenTime(e.time)}，` : `${spokenTime(e.time)}，`;
  if (e.category === "nostalgia" && /相簿|照片|街景/.test(e.title)) return `${nick}，想不想看看以前的照片？${when}${e.title}。`;
  if (e.category === "cognitive" && /拼圖|配對|遊戲|著色|燈謎/.test(e.title)) return `${nick}，我們一起玩個小遊戲好不好？${when}${e.title}。`;
  if (e.category === "physical") return `${nick}，${when}${e.title}。我們慢慢活動手腳，累了就休息喔！`;
  return `${nick}，${when}${e.title}。`;
}
