import { normalize } from "./intents.ts";

export interface SongLike {
  id: string;
  title: string;
  artist: string;
  language: string;
  decade: number;
  category: string;
  favorite: boolean;
}
export type SongCommand =
  | { type: "next" | "prev" | "pause" | "resume" | "louder" | "softer" }
  | { type: "play"; songIds: string[]; reason: string }
  | { type: "unknown" };

const LANGS: [string, string[]][] = [
  ["台語", ["台語", "閩南語", "台灣話"]],
  ["國語", ["國語", "中文"]],
  ["客語", ["客語", "客家"]],
  ["日語", ["日語", "日文", "日本歌"]],
];
const CN: Record<string, number> = { 二: 20, 三: 30, 四: 40, 五: 50, 六: 60, 七: 70, 八: 80, 九: 90 };

function decadeOf(t: string): number | null {
  const full = t.match(/19(\d)0年?代?/);
  if (full) return 1900 + Number(full[1]) * 10;
  // 「民國六十年代」是 1971 起算，要和「六十年代」分開
  const roc = t.match(/民國([二三四五六七八九])十年代/);
  if (roc) return 1911 + CN[roc[1]!]! - 1;
  const cn = t.match(/([二三四五六七八九])十年代/);
  if (cn) return 1900 + CN[cn[1]!]!;
  const num = t.match(/(\d)0年代/);
  return num ? 1900 + Number(num[1]) * 10 : null;
}

export function parseSongCommand(text: string, songs: SongLike[]): SongCommand {
  const t = normalize(text);
  if (!t) return { type: "unknown" };
  if (t.includes("下一首") || t.includes("換一首")) return { type: "next" };
  if (t.includes("上一首") || t.includes("前一首")) return { type: "prev" };
  if (/(暫停|停一下|先停|不要放|別放|停止)/.test(t)) return { type: "pause" };
  if (/(大聲|聽不到)/.test(t)) return { type: "louder" };
  if (/(小聲|太吵)/.test(t)) return { type: "softer" };

  const byTitle = songs.filter((s) => t.includes(normalize(s.title)));
  if (byTitle.length) return { type: "play", songIds: byTitle.map((s) => s.id), reason: byTitle[0]!.title };
  const byArtist = songs.filter((s) => s.artist && t.includes(normalize(s.artist)));
  if (byArtist.length) return { type: "play", songIds: byArtist.map((s) => s.id), reason: `${byArtist[0]!.artist}的歌` };

  let pool = songs;
  const why: string[] = [];
  const decade = decadeOf(t);
  if (decade !== null) {
    pool = pool.filter((s) => s.decade >= decade && s.decade < decade + 10);
    why.push(`${Math.floor(decade / 10) * 10}年代`);
  }
  const lang = LANGS.find(([, words]) => words.some((w) => t.includes(w)));
  if (lang) {
    pool = pool.filter((s) => s.language === lang[0]);
    why.push(lang[0]);
  }
  if (/(最愛|喜歡的|常聽)/.test(t)) {
    pool = pool.filter((s) => s.favorite);
    why.push("最愛的");
  }
  if (why.length) return pool.length ? { type: "play", songIds: pool.map((s) => s.id), reason: `${why.join("")}歌` } : { type: "unknown" };
  if (/(繼續|播放|放歌|聽歌|唱歌)/.test(t)) return { type: "resume" };
  return { type: "unknown" };
}
