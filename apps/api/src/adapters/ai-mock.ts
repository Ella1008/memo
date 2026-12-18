import { matchDestination, needsHelp, normalize, type Candidate } from "@memo/shared";
import type { ActivityKey, AiProvider, ElderContext, MaterialFacts, MoodKey, PhotoInput, Turn } from "./ai.ts";

/** 規則版標籤：從家屬寫的名稱與地點找關鍵字。看不到畫面，所以不猜年代 */
const TAG_WORDS: [RegExp, string][] = [
  [/騎樓/, "騎樓"], [/老街|街/, "街景"], [/城門/, "城門"], [/廟/, "廟宇"], [/燈籠/, "紅燈籠"], [/年貨|小吃|攤/, "市集攤販"],
  [/圍爐|年夜飯/, "圍爐"], [/紅包/, "紅包"], [/過年|新年|春節/, "過年"], [/野餐|草地/, "野餐"], [/涼亭|湖/, "湖邊涼亭"],
  [/三合院/, "三合院"], [/風車/, "風車"], [/稻田/, "稻田"], [/蝴蝶/, "蝴蝶"], [/書|讀/, "閱讀"], [/教室|上課/, "教室"],
  [/排球|運動/, "運動會"], [/同學|朋友/, "同學"], [/義診|醫療|藥/, "醫療服務"], [/健康宣導|社區/, "社區活動"], [/全家|一家人|家人/, "全家福"],
];

/** 規則版回覆。沒有 Claude 金鑰或呼叫失敗時使用，畫面會標示「模擬」。 */
export class MockAi implements AiProvider {
  readonly name = "mock";

  async chat(elder: ElderContext, _language: string, history: Turn[], text: string) {
    const t = normalize(text);
    if (needsHelp(text)) return "聽起來您不太舒服。先坐下來休息。要不要我現在請家人來幫忙？";
    if (elder.sensitiveTopics.some((s) => t.includes(normalize(s)))) return "嗯，我在這裡陪您。我們來聽首歌，好不好？";
    if (/(吃|飯|菜|麵|粥)/.test(t)) return "聽起來很好吃呢。您平常最喜歡吃什麼？";
    if (/(痛|痠|酸酸|不舒服|頭暈|沒力)/.test(t)) return "這樣不太舒服呢。先坐著歇一下。要不要我跟家人說一聲？";
    if (/(天氣|太陽|下雨|好熱|好冷)/.test(t)) return "謝謝您告訴我。出門記得帶水，慢慢走。今天想做什麼呢？";
    if (/(孫|兒子|女兒|家人)/.test(t)) return "您說到家人，聲音都變溫柔了。想不想看看家人的照片？";
    if (/(歌|唱)/.test(t)) return "我也喜歡聽歌。要不要一起去聽聽老歌？";
    if (/(累|睏|想睡)/.test(t)) return "那我們休息一下。想聊的時候，我都在。";
    const replies = ["嗯，我有在聽。您慢慢說。", "這樣啊，後來呢？", "謝謝您跟我說這些。您現在心情怎麼樣？", "聽您說話真好。還想說什麼嗎？"];
    return replies[history.filter((x) => x.role === "user").length % replies.length]!;
  }
  async summarize(_elder: ElderContext, turns: Turn[]) {
    const said = turns.filter((t) => t.role === "user").map((t) => t.text);
    return `（模擬摘要）聊了 ${said.length} 句。提到：${said.slice(0, 3).map((s) => `「${s.slice(0, 20)}」`).join("、")}。`;
  }
  async mood(_elder: ElderContext, mood: MoodKey) {
    const table: Record<MoodKey, { reply: string; activity: ActivityKey }> = {
      great: { reply: "看到您這麼開心，我也好開心！要不要聽首歌？", activity: "songs" },
      good: { reply: "今天不錯呢。我們來看看老照片，好嗎？", activity: "memory" },
      okay: { reply: "平平順順也很好。要不要跟我聊聊天？", activity: "chat" },
      sad: { reply: "難過的時候，有我陪著您。想不想看看家人？", activity: "family" },
      upset: { reply: "心裡悶悶的，說出來會舒服一點。我聽您說。", activity: "chat" },
    };
    return table[mood];
  }
  async memoryQuestion(_elder: ElderContext, m: MaterialFacts, asked: string[]) {
    const pool = [
      "看著這張照片，您第一個想到什麼？",
      m.place ? `您去過${m.place}嗎？` : "這個地方，您覺得熟悉嗎？",
      "照片裡，您最喜歡哪個地方？",
      "這張照片讓您想到誰呢？",
      "如果現在在那裡，您想做什麼？",
    ];
    return pool.find((q) => !asked.includes(q)) ?? "謝謝您陪我看照片。想再看別張嗎？";
  }
  async destination(text: string, candidates: Candidate[]) {
    return matchDestination(text, candidates);
  }
  /** 規則版：照紀錄的順序挑重點，不改寫內容 */
  async dailySummary(elder: ElderContext, records: string[]) {
    const pick = (re: RegExp) => records.filter((r) => re.test(r));
    const attention = pick(/^要留意：/).map((r) => r.replace(/^要留意：/, ""));
    const status = pick(/^狀況：/).map((r) => r.replace(/^狀況：/, ""));
    const did = pick(/^做了：/).map((r) => r.replace(/^做了：/, ""));
    const parts = [
      attention.length ? `要留意：${attention.slice(0, 2).join("；")}。` : "",
      status.length ? `${elder.nickname}今天${status.slice(0, 2).join("，")}。` : "",
      did.length ? `做了${did.slice(0, 4).join("、")}。` : `${elder.nickname}今天沒有活動紀錄。`,
    ];
    return parts.filter(Boolean).join("");
  }
  async tagPhoto(p: PhotoInput) {
    const text = `${p.title} ${p.place}`;
    return { tags: [...new Set(TAG_WORDS.filter(([re]) => re.test(text)).map(([, t]) => t))].slice(0, 8), decade: null };
  }
}
