import { and, desc, eq } from "drizzle-orm";
import { files, materials, songs } from "../db/schema.ts";
import type { Ctx } from "./context.ts";
import { withAi } from "./context.ts";
import type { Elder } from "./travel.ts";

type Material = typeof materials.$inferSelect;
type Song = typeof songs.$inferSelect;

/**
 * 「回憶高峰」：一般人對 10 到 30 歲之間的事記得最清楚，懷舊治療常從這段時期的歌與照片開始。
 * 回傳涵蓋這段年紀的年代，例如 1942 年出生 → 1950、1960、1970 年代。
 */
export const YOUTH_AGES = [10, 30] as const;
export function youthDecades(birthYear: number): number[] {
  const from = Math.floor((birthYear + YOUTH_AGES[0]) / 10) * 10;
  const to = Math.floor((birthYear + YOUTH_AGES[1]) / 10) * 10;
  const out: number[] = [];
  for (let d = from; d <= to; d += 10) out.push(d);
  return out;
}
/** 某個年代時長者大約幾歲，例如「十幾歲」「二十幾歲」 */
export function ageInDecade(birthYear: number, decade: number): string {
  const age = Math.max(0, decade + 5 - birthYear);
  const tens = Math.floor(age / 10);
  return tens === 0 ? "小時候" : `${["", "十", "二十", "三十", "四十", "五十", "六十", "七十", "八十"][tens] ?? `${tens}0`}幾歲`;
}

/** 照片分類大約對應的人生階段，照片沒有推測年代時用來排序 */
const CATEGORY_AGE: Record<string, [number, number] | null> = {
  childhood: [0, 12], school: [7, 22], work: [20, 60], hometown: null, festival: null, family: null,
};

export interface Recommended<T> { item: T; reason: string }

export function recommendSongs(elder: Pick<Elder, "birthYear">, all: Song[], limit = 6): Recommended<Song>[] {
  const decades = youthDecades(elder.birthYear);
  return all
    .filter((s) => decades.includes(s.decade))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.playCount - a.playCount || a.decade - b.decade)
    .slice(0, limit)
    .map((s) => ({ item: s, reason: `${s.decade} 年代的歌，那時您${ageInDecade(elder.birthYear, s.decade)}` }));
}

/**
 * 先選看起來是長者年輕時候的照片（AI 推測的年代落在回憶高峰）；不夠時，
 * 再補小時候、學生時代這類人生階段相近的照片。理由會說明是怎麼選的，不把推測當事實。
 */
export function recommendPhotos(elder: Pick<Elder, "birthYear">, all: Material[], limit = 6): Recommended<Material>[] {
  const decades = youthDecades(elder.birthYear);
  const photos = all.filter((m) => m.media === "photo");
  const byEra = photos
    .filter((m) => m.eraGuess !== null && decades.includes(m.eraGuess))
    .map((m) => ({ item: m, reason: `照片看起來是 ${m.eraGuess} 年代，那時您${ageInDecade(elder.birthYear, m.eraGuess!)}` }));
  const youth = [elder.birthYear + YOUTH_AGES[0], elder.birthYear + YOUTH_AGES[1]];
  const byStage = photos
    .filter((m) => m.eraGuess === null && !byEra.some((r) => r.item.id === m.id))
    .filter((m) => {
      const ages = CATEGORY_AGE[m.category];
      return ages && elder.birthYear + ages[1] >= youth[0]! && elder.birthYear + ages[0] <= youth[1]!;
    })
    .map((m) => ({ item: m, reason: m.category === "childhood" ? "小時候的回憶" : m.category === "school" ? "學生時代的回憶" : "年輕時工作的回憶" }));
  return [...byEra, ...byStage].slice(0, limit);
}

export async function recommendationsFor(ctx: Ctx, elder: Elder) {
  const [allSongs, allMaterials] = await Promise.all([
    ctx.db.select().from(songs).where(eq(songs.elderId, elder.id)),
    ctx.db.select().from(materials).where(eq(materials.elderId, elder.id)).orderBy(desc(materials.createdAt)),
  ]);
  const decades = youthDecades(elder.birthYear);
  return {
    decades,
    ages: `${YOUTH_AGES[0]} 到 ${YOUTH_AGES[1]} 歲`,
    songs: recommendSongs(elder, allSongs).map(({ item, reason }) => ({ id: item.id, title: item.title, artist: item.artist, decade: item.decade, reason })),
    photos: recommendPhotos(elder, allMaterials).map(({ item, reason }) => ({ id: item.id, reason })),
  };
}

/** 替一張照片加標籤。有 AI 時看圖；AI 不能用時改用說明文字裡的關鍵字（不推測年代） */
export async function tagMaterial(ctx: Ctx, elderId: string, materialId: string) {
  const [row] = await ctx.db.select({ m: materials, f: files }).from(materials).innerJoin(files, eq(files.id, materials.fileId))
    .where(and(eq(materials.id, materialId), eq(materials.elderId, elderId)));
  if (!row || row.m.media !== "photo") return null;
  const bytes = await ctx.storage.get(row.f.key);
  const { value, provider } = await withAi(ctx, (ai) => ai.tagPhoto({ bytes, mime: row.f.mime, title: row.m.title, place: row.m.place, category: row.m.category }));
  const [m] = await ctx.db.update(materials)
    .set({ tags: value.tags, eraGuess: value.decade, tagSource: provider === "mock" ? "rule" : "ai" })
    .where(eq(materials.id, materialId)).returning();
  ctx.bus.changed(elderId, "materials");
  return m!;
}
