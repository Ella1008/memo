import { twDate, twDateTime } from "@memo/shared";
import { and, eq, like } from "drizzle-orm";
import { hasConsent, setConsent } from "../services/consent.ts";
import type { Ctx } from "../services/context.ts";
import { chats, chatSummaries, interactionLogs, moodLogs, occurrences } from "./schema.ts";
import { DEMO } from "./seed.ts";

/** 示範用：替虛構長者「王奶奶」填入一天的紀錄，看今日摘要長什麼樣子。再按一次會重填，不會變兩份 */
export async function fillSampleDay(ctx: Ctx) {
  const { db } = ctx, { elderId } = DEMO;
  const date = twDate(ctx.clock.now());
  const at = (time: string) => twDateTime(date, time);
  const mine = `sample-${date}-`;
  for (const t of [chats, interactionLogs, moodLogs, occurrences] as const) await db.delete(t).where(and(eq(t.elderId, elderId), like(t.id, `${mine}%`)));
  // 聊天重點要長者同意才看得到；這裡替虛構長者打開
  if (!(await hasConsent(ctx, elderId, "chat_summary"))) await setConsent(ctx, elderId, "chat_summary", true, "elder", null);

  const talk = [
    { id: `${mine}chat1`, time: "10:20", turnCount: 9, coughs: 2, chokes: 0, summary: "聊到年輕時在台南做裁縫，說最喜歡替女兒做洋裝。心情不錯。" },
    { id: `${mine}chat2`, time: "14:20", turnCount: 12, coughs: 4, chokes: 1, summary: "說昨晚睡得不太好，膝蓋有點痠。很期待星期天孫子回來，想煮滷肉給他吃。" },
  ];
  await db.insert(chats).values(talk.map(({ id, time, turnCount, coughs, chokes }) => ({ id, elderId, language: "國語" as const, turns: [], turnCount, coughs, chokes, startedAt: at(time), lastActiveAt: at(time), endedAt: at(time) })));
  await db.insert(chatSummaries).values(talk.map(({ id, time, summary }) => ({ id: `${id}-s`, elderId, chatId: id, consentId: "sample", summary, provider: "mock", createdAt: at(time) })));
  await db.insert(moodLogs).values({ id: `${mine}mood`, elderId, mood: "good", note: "孫子要回來了", reply: "聽起來真開心。", createdAt: at("10:40") });
  await db.insert(interactionLogs).values([
    { id: `${mine}memory`, elderId, type: "memory", detail: "", createdAt: at("10:50") },
    { id: `${mine}song1`, elderId, type: "song", detail: "", createdAt: at("13:30") }, { id: `${mine}song2`, elderId, type: "song", detail: "", createdAt: at("13:35") },
  ]);
  // 當天真的有跳過喝水提醒就用真的，不重複填
  const real = await db.select({ key: occurrences.dedupeKey }).from(occurrences).where(and(eq(occurrences.elderId, elderId), eq(occurrences.kind, "water"), like(occurrences.dedupeKey, `%:${date}:%`)));
  const water = ([["09:30", "done"], ["11:00", "done"], ["14:00", "unsure"]] as const).filter(([t]) => !real.some((r) => r.key.includes(`:${t}`)));
  if (water.length) await db.insert(occurrences).values(water.map(([time, status]) => ({
    id: `${mine}water${time}`, elderId, dedupeKey: `sample:${date}:${time}`, kind: "water" as const, refId: null, title: "喝水", speech: "", lines: [], needsResponse: true, priority: 5, status,
    scheduledFor: at(time), firedAt: at(time), respondedAt: at(time), via: "button",
  })));
  ctx.bus.changed(elderId, "chats", "moods", "reminders");
}
