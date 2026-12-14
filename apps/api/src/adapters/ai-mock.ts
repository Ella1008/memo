import { matchDestination, needsHelp, normalize, type Candidate } from "@memo/shared";
import type { ActivityKey, AiProvider, ElderContext, MaterialFacts, MoodKey, Turn } from "./ai.ts";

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
}
