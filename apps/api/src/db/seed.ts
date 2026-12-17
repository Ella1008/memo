import { addDays, twDate } from "@memo/shared";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { MOCK_PLACES } from "../adapters/maps-mock.ts";
import { MockRobot } from "../adapters/robot.ts";
import type { Ctx } from "../services/context.ts";
import { saveFile, sniff } from "../services/files.ts";
import { hashSecret } from "../services/security.ts";
import { DEMO_ACTIVITIES, DEMO_HOSPITAL_ID, demoActivityDetails } from "./demo-calendar.ts";
import { SCENES } from "./scenes.ts";
import * as s from "./schema.ts";

export const DEMO = { elderId: "demo-elder", deviceCode: "demo", pin: "1234", email: "family@example.com", password: "memo-demo" } as const;

/** 虛構長者「王奶奶」。重設時保留帳號與登入狀態，其他資料全部還原。 */
export async function seedDemo(ctx: Ctx): Promise<void> {
  const { db } = ctx;
  const elderId = DEMO.elderId;
  const now = ctx.clock.now();
  const today = twDate(now);

  const oldFiles = await db.select().from(s.files).where(eq(s.files.elderId, elderId));
  const profile = {
    deviceCode: DEMO.deviceCode, name: "王秀蘭", nickname: "王奶奶", birthYear: 1942, birthplace: "台南",
    schools: [{ name: "示範國小", era: "1949–1955" }], occupation: "成衣廠車縫師傅",
    languages: ["國語" as const, "台語" as const], interests: ["聽老歌", "種花", "做菜"], sensitiveTopics: ["過世的先生", "開刀"],
    bufferMinutes: 10, walkPaceFactor: 1.3, locationRetentionDays: 30, pinHash: await hashSecret(DEMO.pin), pinFails: 0, pinLockedUntil: null,
  };
  await db.insert(s.elders).values({ id: elderId, ...profile }).onConflictDoUpdate({ target: s.elders.id, set: profile });
  await db
    .insert(s.users)
    .values({ id: "demo-user", elderId, email: DEMO.email, passwordHash: await hashSecret(DEMO.password), displayName: "王小美", role: "family", isLegalGuardian: false })
    .onConflictDoNothing();

  for (const t of [
    s.chatSummaries, s.chats, s.locationPoints, s.tripLogs, s.trips, s.routePlans, s.activityLogs, s.calendarEvents, s.careRecords, s.places, s.healthReports, s.photoRecords, s.materials,
    s.playlists, s.songs, s.files, s.reminders, s.occurrences, s.medicationLogs, s.mealLogs, s.moodLogs, s.sosEvents, s.notifications, s.deviceStatus,
    s.deviceLogs, s.dailyReports, s.consentRecords, s.auditLogs, s.interactionLogs, s.familyMembers,
  ]) {
    await db.delete(t).where(eq(t.elderId, elderId));
  }
  for (const f of oldFiles) await ctx.storage.delete(f.key);

  await db.insert(s.familyMembers).values([
    { elderId, name: "王小美", relation: "女兒", phone: "0900-000-001", email: "daughter@example.com", lineUserId: "demo-line-daughter", isCaregiver: true, channels: ["inapp", "sms", "line"] },
    { elderId, name: "王大明", relation: "兒子", phone: "0900-000-002", email: "son@example.com", lineUserId: "", isCaregiver: false, channels: ["inapp", "email"] },
    // 照顧者：長者可以直接打電話、傳簡訊。不是「主要照護者」，所以不會收到每一則未回應通知（求助時一樣會通知）
    { elderId, name: "林小姐", relation: "照顧者", phone: "0900-000-003", email: "", lineUserId: "", isCaregiver: false, channels: ["inapp", "sms"] },
  ]);

  const at = (id: string) => MOCK_PLACES.find((p) => p.placeId === id)!;
  const place = (id: string, type: (typeof s.places.$inferInsert)["type"], rest: Partial<typeof s.places.$inferInsert> = {}) => {
    const p = at(id);
    return { id: `demo-${id}`, elderId, name: p.name, type, address: p.address, googlePlaceId: p.placeId, lat: p.lat, lng: p.lng, geocodedAt: now, mode: "walk" as const, estimatedMinutes: null, directions: [], note: "", ...rest };
  };
  const steps = (...texts: string[]) => texts.map((text) => ({ text, lat: null, lng: null }));
  await db.insert(s.places).values([
    place("mock-home", "home", { name: "我的家" }),
    place("mock-hospital", "hospital", {
      estimatedMinutes: 20, note: "櫃台在一樓右手邊",
      directions: steps("出門往右走，走到土地公廟", "看到紅綠燈，等綠燈再過馬路", "沿著紅磚道走，經過阿卿麵店", "看到白色大樓就是醫院，從正門進去"),
    }),
    place("mock-clinic", "hospital", { mode: "family", estimatedMinutes: 10 }),
    place("mock-community", "community"),
    place("mock-friend", "friend"),
    place("mock-noodle", "restaurant"),
    // 神經內科回診的醫院。連結是家屬貼的 Google 地圖分享連結；沒有座標，米莫不自己畫路線，由家人陪同前往
    {
      id: DEMO_HOSPITAL_ID, elderId, name: "北醫附醫", type: "hospital" as const, address: "110臺北市信義區雙和里吳興街252號",
      googlePlaceId: null, lat: null, lng: null, geocodedAt: null, mode: "family" as const, estimatedMinutes: null, directions: [],
      note: "神經內科回診，家人或照護者陪同", mapUrl: "https://share.google/wHgLB74YFgI82oJar",
    },
  ]);

  // 2026 年 12 月與 2027 年 1–3 月的活動（見 demo-calendar.ts），全部是虛構的展示資料。
  // 不放每天固定的作息（三餐、吃藥），「今日提醒」跟著當天的行事曆走；家屬需要時可以自己新增
  const activities = DEMO_ACTIVITIES.map((a) => ({ a, d: demoActivityDetails(a) }));
  await db.insert(s.calendarEvents).values(activities.map(({ a, d }) => ({
    id: a.id, elderId, title: a.title, type: d.type, date: a.date, time: a.time, note: d.note, placeId: d.placeId, address: null,
    category: d.category, bring: d.bring, remindMinutes: d.remindMinutes, speech: d.speech,
  })));
  await db.insert(s.visitInfos).values(activities.flatMap(({ a, d }) => (d.visit ? [{ eventId: a.id, ...d.visit }] : [])));

  const song = (title: string, artist: string, language: string, decade: number, favorite = false) =>
    ({ id: crypto.randomUUID() as string, elderId, title, artist, language, decade, category: `${language}老歌`, favorite });
  const songs = [
    song("望春風", "純純", "台語", 1930, true), song("雨夜花", "純純", "台語", 1930), song("月夜愁", "純純", "台語", 1930), song("四季紅", "純純、豔豔", "台語", 1930),
    song("綠島小夜曲", "紫薇", "國語", 1950), song("月亮代表我的心", "鄧麗君", "國語", 1970, true), song("小城故事", "鄧麗君", "國語", 1970), song("客家本色", "涂敏恆", "客語", 1980),
  ];
  await db.insert(s.songs).values(songs);
  await db.insert(s.playlists).values({ elderId, name: "下午慢慢聽", songIds: [songs[0]!.id, songs[4]!.id, songs[5]!.id] });

  const scene = async (id: string, svg: string, m: Omit<typeof s.materials.$inferInsert, "id" | "elderId" | "fileId" | "media" | "source" | "createdAt">) => {
    const file = await saveFile(ctx, elderId, Buffer.from(svg), "image/svg+xml", `file-${id}`);
    return { id, elderId, fileId: file.id, media: "photo" as const, source: "系統內建示意插圖", createdAt: now, ...m };
  };
  // AI 生成的懷舊情境示意圖，不是長者真實的人生經歷。說明只寫畫面上看得到的，年代與故事留空
  const photo = async (id: string, name: string, m: Pick<typeof s.materials.$inferInsert, "title" | "category" | "place" | "people">) => {
    const bytes = readFileSync(join(ctx.env.DEMO_PHOTOS_DIR, name));
    const kind = sniff(bytes);
    if (kind?.media !== "photo") throw new Error(`${name} 不是照片`);
    const file = await saveFile(ctx, elderId, bytes, kind.mime, `file-${id}`);
    // 比插圖晚一點建立，長者端會先看到照片
    return { id, elderId, fileId: file.id, media: "photo" as const, source: "AI生成・懷舊情境示意圖", era: "", story: "", createdAt: new Date(now.getTime() + 1000), ...m };
  };
  await db.insert(s.materials).values([
    await photo("demo-photo-pinwheel", "childhood-pinwheel.jpg", { title: "在三合院前拿風車", category: "childhood", place: "三合院", people: "" }),
    await photo("demo-photo-butterfly", "childhood-butterfly.jpg", { title: "在稻田邊追蝴蝶", category: "childhood", place: "稻田小路", people: "" }),
    await photo("demo-photo-reading", "childhood-reading.jpg", { title: "坐在窗邊看故事書", category: "childhood", place: "家裡", people: "" }),
    await photo("demo-photo-classroom", "school-classroom.jpg", { title: "在教室裡", category: "school", place: "北一女", people: "" }),
    await photo("demo-photo-volleyball", "school-volleyball.jpg", { title: "運動會打排球", category: "school", place: "學校操場", people: "同學" }),
    await photo("demo-photo-friends", "school-friends.jpg", { title: "和同學在樹下聊天", category: "school", place: "北一女", people: "同學" }),
    await photo("demo-photo-health-talk", "work-health-talk.jpg", { title: "社區健康宣導", category: "work", place: "社區", people: "社區的長輩" }),
    await photo("demo-photo-relief", "work-relief-tent.jpg", { title: "在醫療站整理藥品", category: "work", place: "醫療帳篷", people: "" }),
    await photo("demo-photo-clinic", "work-clinic.jpg", { title: "義診", category: "work", place: "", people: "" }),
    // 家屬提供的王奶奶全家合照（示範用）
    await photo("demo-photo-family-picnic", "family-picnic.jpg", { title: "全家在大樹下野餐", category: "family", place: "大樹下的草地", people: "王奶奶和家人" }),
    await photo("demo-photo-family-pavilion", "family-pavilion.jpg", { title: "全家在湖邊涼亭出遊", category: "family", place: "湖邊的涼亭", people: "王奶奶和家人" }),
    await photo("demo-photo-hometown-arcade", "hometown-arcade.jpg", { title: "媽媽帶孩子在老街騎樓前", category: "hometown", place: "老街騎樓，遠方是城門", people: "媽媽和兩個孩子" }),
    await photo("demo-photo-hometown-street", "hometown-street.jpg", { title: "中山南路的熱鬧街景", category: "hometown", place: "中山南路", people: "" }),
    await photo("demo-photo-festival-temple", "festival-temple.jpg", { title: "廟口掛滿紅燈籠", category: "festival", place: "廟口", people: "來拜拜的人" }),
    await photo("demo-photo-festival-new-year", "festival-new-year.jpg", { title: "過年全家圍爐、拿紅包", category: "festival", place: "家裡", people: "全家人" }),
    await photo("demo-photo-festival-temple-snacks", "festival-temple-snacks.jpg", { title: "過年逛廟口小吃街", category: "festival", place: "廟前的街上，有燒仙草、花生湯、年糕", people: "一家人和逛街的人" }),
    await photo("demo-photo-festival-shopping", "festival-new-year-shopping.jpg", { title: "熱鬧的年貨大街", category: "festival", place: "通往廟口的街上", people: "辦年貨的人" }),
    await scene("demo-street-now", SCENES.streetNow(), { title: "現在的老街", category: "hometown", era: "2020 年代", place: "台南老街", people: "", story: "" }),
    await scene("demo-street-then", SCENES.streetThen(), { title: "以前的老街", category: "hometown", era: "1960 年代", place: "台南老街", people: "", story: "以前街上有很多小店。", pairedNowId: "demo-street-now" }),
    await scene("demo-school-now", SCENES.schoolNow(), { title: "現在的學校", category: "school", era: "2020 年代", place: "示範國小", people: "", story: "" }),
    await scene("demo-school-then", SCENES.schoolThen(), { title: "以前的學校", category: "school", era: "1950 年代", place: "示範國小", people: "", story: "木造教室，旁邊有一棵大榕樹。", pairedNowId: "demo-school-now" }),
    await scene("demo-station-now", SCENES.stationNow(), { title: "現在的火車站", category: "childhood", era: "2020 年代", place: "火車站", people: "", story: "" }),
    await scene("demo-station-then", SCENES.stationThen(), { title: "以前的火車站", category: "childhood", era: "1950 年代", place: "火車站", people: "", story: "", pairedNowId: "demo-station-now" }),
    await scene("demo-grocery", SCENES.grocery(), { title: "柑仔店", category: "childhood", era: "1950 年代", place: "巷口", people: "", story: "玻璃罐裡裝滿糖果。" }),
    await scene("demo-sewing", SCENES.sewing(), { title: "縫紉機", category: "work", era: "1970 年代", place: "成衣廠", people: "", story: "以前在成衣廠做車縫。" }),
    await scene("demo-table", SCENES.table(), { title: "一家人吃飯", category: "family", era: "1970 年代", place: "家裡", people: "全家人", story: "" }),
    await scene("demo-lanterns", SCENES.lanterns(), { title: "廟口的燈籠", category: "festival", era: "1960 年代", place: "廟口", people: "", story: "" }),
  ]);

  // 排程器每秒會寫電量，重設途中它可能已經先寫回一筆，所以用 upsert
  const device = { elderId, battery: 86, dock: "undocked" as const, updatedAt: now };
  await db.insert(s.deviceStatus).values(device).onConflictDoUpdate({ target: s.deviceStatus.elderId, set: device });
  const robot = ctx.robots.get(elderId);
  if (robot instanceof MockRobot) {
    robot.state = "undocked";
    robot.setBattery(86);
  }
}
