import { ACTIVITY_STATUS_LABEL, MOOD_LABEL, PARTICIPATION_LABEL, twDate, twTime, type ExportDataset } from "@memo/shared";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import {
  activityLogs, calendarEvents, chatMetrics, chats, chatSummaries, dailyReports, elders, familyMembers, healthReports, moodLogs, places, users,
} from "../db/schema.ts";
import type { Ctx } from "./context.ts";

/**
 * 去識別化匯出，給研究或成效評估用（例如用 pandas 分析）。
 * - 長者姓名與稱呼換成「長者A」，家屬與照護者依序換成「家屬1」「家屬2」…
 * - 電話、Email、地址一律遮蔽；自由輸入的文字（心情備註、健康回報、聊天重點）也會替換
 * - 出生年只留年代，出生地只留第一個地名
 * 日期保留，因為分析需要時間順序。這不是匿名化：搭配其他資料仍可能認出本人，匯出檔請妥善保管。
 */

const PHONE = /(?:\+?886[-\s]?|0)\d{1,3}[-\s]?\d{3,4}[-\s]?\d{3,4}/g;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

export async function makeScrubber(ctx: Ctx, elderId: string) {
  const [[elder], members, accounts, ps] = await Promise.all([
    ctx.db.select().from(elders).where(eq(elders.id, elderId)),
    ctx.db.select().from(familyMembers).where(eq(familyMembers.elderId, elderId)),
    ctx.db.select().from(users).where(eq(users.elderId, elderId)),
    ctx.db.select().from(places).where(eq(places.elderId, elderId)),
  ]);
  const pairs: [string, string][] = [];
  if (elder) for (const n of [elder.name, elder.nickname]) if (n.trim()) pairs.push([n.trim(), "長者A"]);
  const people = [...new Set([...members.map((m) => m.name), ...accounts.map((u) => u.displayName)].map((n) => n.trim()).filter(Boolean))];
  people.forEach((n, i) => pairs.push([n, `家屬${i + 1}`]));
  for (const p of ps) if (p.address.trim()) pairs.push([p.address.trim(), "[地址]"]);
  // 長的先換，避免「王小美」被「王小」先換掉一半
  pairs.sort((a, b) => b[0].length - a[0].length);
  const scrub = (text: string) => {
    let t = text.replace(EMAIL, "[Email]").replace(PHONE, "[電話]");
    for (const [from, to] of pairs) t = t.split(from).join(to);
    return t;
  };
  return { scrub, elder: elder ?? null };
}

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** 開頭加 BOM，Excel 才會用 UTF-8 開啟中文 */
export const toCsv = (header: string[], rows: unknown[][]) => "﻿" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

export async function exportCsv(ctx: Ctx, elderId: string, dataset: ExportDataset): Promise<string> {
  const { scrub, elder } = await makeScrubber(ctx, elderId);
  const { db } = ctx;
  const code = "長者A";
  switch (dataset) {
    case "profile": {
      if (!elder) return toCsv(["代號"], []);
      return toCsv(["代號", "出生年代", "出生地區", "慣用語言", "以前的工作類別", "興趣"], [[
        code, `${Math.floor(elder.birthYear / 10) * 10} 年代`, elder.birthplace.slice(0, 2), elder.languages.join("、"), scrub(elder.occupation), elder.interests.map(scrub).join("、"),
      ]]);
    }
    case "reports": {
      const rows = await db.select().from(dailyReports).where(eq(dailyReports.elderId, elderId)).orderBy(asc(dailyReports.date));
      return toCsv(["代號", "日期", "今日摘要", "狀況", "做了什麼", "要留意", ...(rows[0]?.sections.map((s) => s.title) ?? [])], rows.map((r) => [
        code, r.date, scrub(r.overview?.text ?? ""), scrub(r.overview?.status.join("；") ?? ""), scrub(r.overview?.did.join("；") ?? ""), scrub(r.overview?.attention.join("；") ?? ""),
        ...r.sections.map((s) => scrub(s.items.join("；"))),
      ]));
    }
    case "activities": {
      const rows = await db.select({ e: calendarEvents, log: activityLogs }).from(calendarEvents).leftJoin(activityLogs, eq(activityLogs.eventId, calendarEvents.id))
        .where(and(eq(calendarEvents.elderId, elderId), isNotNull(activityLogs.id))).orderBy(asc(calendarEvents.date), asc(calendarEvents.time));
      return toCsv(["代號", "日期", "時間", "活動", "分類", "狀態", "參與程度", "活動後心情"], rows.map(({ e, log }) => [
        code, e.date, e.time ?? "", scrub(e.title), e.category, ACTIVITY_STATUS_LABEL[log!.status], log!.participation ? PARTICIPATION_LABEL[log!.participation] : "", log!.mood ? MOOD_LABEL[log!.mood] : "",
      ]));
    }
    case "moods": {
      const rows = await db.select().from(moodLogs).where(eq(moodLogs.elderId, elderId)).orderBy(asc(moodLogs.createdAt));
      return toCsv(["代號", "日期", "時間", "心情", "長者說的話"], rows.map((m) => [code, twDate(m.createdAt), twTime(m.createdAt), MOOD_LABEL[m.mood], scrub(m.note)]));
    }
    case "health": {
      const rows = await db.select().from(healthReports).where(eq(healthReports.elderId, elderId)).orderBy(asc(healthReports.createdAt));
      return toCsv(["代號", "日期", "時間", "在做什麼", "身體感覺"], rows.map((h) => [code, twDate(h.createdAt), twTime(h.createdAt), scrub(h.activity), scrub(h.feeling)]));
    }
    case "chats": {
      const rows = await db.select({ c: chats, s: chatSummaries }).from(chats).leftJoin(chatSummaries, eq(chatSummaries.chatId, chats.id))
        .where(eq(chats.elderId, elderId)).orderBy(asc(chats.startedAt));
      return toCsv(["代號", "日期", "時間", "語言", "長者說了幾句", "聊天重點"], rows.map(({ c, s }) => [code, twDate(c.startedAt), twTime(c.startedAt), c.language, c.turnCount, scrub(s?.summary ?? "")]));
    }
    case "cognition": {
      const rows = await db.select().from(chatMetrics).where(eq(chatMetrics.elderId, elderId)).orderBy(asc(chatMetrics.date), asc(chatMetrics.createdAt));
      return toCsv(["代號", "日期", "句數", "字數", "平均每句字數", "詞彙豐富度", "重複敘事比例", "語速（字／分鐘）"], rows.map((m) => [
        code, m.date, m.utterances, m.chars, m.utterances ? (m.chars / m.utterances).toFixed(1) : "", m.richness.toFixed(3), m.repeatRatio.toFixed(3), m.charsPerMinute?.toFixed(0) ?? "",
      ]));
    }
  }
}

/** 檔名不放長者姓名 */
export const exportFileName = (dataset: ExportDataset, now: Date) => `memo-${dataset}-${twDate(now)}.csv`;
