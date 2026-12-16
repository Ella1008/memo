import { ACTIVITY_CATEGORY_LABEL, type ACTIVITY_CATEGORIES } from "@memo/shared";
import { Footprints, House, Images, PartyPopper, Puzzle, Stethoscope, Sun, Users, type LucideIcon } from "lucide-react";

export type ActivityCategory = (typeof ACTIVITY_CATEGORIES)[number];
/** 分類同時用顏色、圖示和文字表示，不只靠顏色 */
export const CATEGORY_ICON: Record<ActivityCategory, LucideIcon> = {
  medical: Stethoscope, cognitive: Puzzle, nostalgia: Images, physical: Footprints, social: Users, family: House, life: Sun, festival: PartyPopper,
};
export function CategoryChip({ category }: { category: ActivityCategory }) {
  const Icon = CATEGORY_ICON[category];
  return <span className={`cat cat-${category}`}><Icon aria-hidden />{ACTIVITY_CATEGORY_LABEL[category]}</span>;
}
