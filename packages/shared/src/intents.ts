/**
 * 短回應的語音意圖。這些回應牽涉用藥與出門安全，所以用明確規則而不是模型判斷，
 * 聽不懂就回 "unknown"，由畫面請長者再說一次。
 */
export type ReminderIntent = "done" | "later" | "unsure" | "unknown";
export type DepartureIntent = "ack" | "companion" | "unsure" | "unknown";
export type YesNo = "yes" | "no" | "unknown";
export type NavIntent = "next" | "repeat" | "back" | "lost" | "stop" | "unknown";

export const normalize = (s: string) => s.replace(/[\s，。！？、,.!?~～…「」]/g, "").toLowerCase();

const any = (t: string, words: string[]) => words.some((w) => t.includes(w));

const UNSURE = ["不確定", "不知道", "不曉得", "忘記", "忘了", "不記得", "記不得", "好像"];
const NOT_YET = ["還沒", "還沒有", "沒吃", "沒有吃", "尚未", "未吃", "不想吃", "不要吃", "不吃"];
const LATER = ["等一下", "等下", "等等", "待會", "晚點", "晚一點", "稍等", "再等", "再說", "一下再", "吃飽再"];
const QUESTION = ["了沒", "了嗎", "了沒有", "是不是", "有沒有"];

export function parseReminder(text: string): ReminderIntent {
  const t = normalize(text);
  if (!t) return "unknown";
  if (any(t, UNSURE) || any(t, QUESTION)) return "unsure";
  if (any(t, LATER) || any(t, NOT_YET)) return "later";
  if (any(t, ["吃了", "吃過", "吃完", "吃飽", "有吃", "吃好", "好了", "完成", "用過了", "準備好", "知道了", "收到", "了解"])) return "done";
  if (/^(好|好的|好啊|對|有|嗯好)$/.test(t)) return "done";
  return "unknown";
}

/** 回答「是嗆到了嗎？」 */
export function parseChoke(text: string): YesNo {
  const t = normalize(text);
  if (any(t, ["沒有", "沒嗆", "沒事", "不是", "不用", "只是咳"])) return "no";
  if (t.includes("嗆")) return "yes";
  return parseYesNo(text);
}

/** 喝水提醒的回答。「不想喝」是 unsure：尊重長者，不再追問 */
export function parseWater(text: string): ReminderIntent {
  const t = normalize(text);
  if (any(t, ["不想", "不要", "不喝", "不渴"])) return "unsure";
  if (any(t, LATER) || any(t, ["還沒", "沒喝", "沒有喝"])) return "later";
  if (any(t, ["喝了", "喝過", "喝完", "有喝", "喝好"]) && !any(t, QUESTION)) return "done";
  return parseReminder(text);
}

/** 活動中問「要不要拍一張？」。done 是答應，unsure 是不想拍 */
export function parsePhoto(text: string): ReminderIntent {
  const t = normalize(text);
  if (any(t, LATER)) return "later";
  if (/^(幫我|幫我們|來|一起)?拍(吧|啊|一張|照|張)/.test(t)) return "done";
  const a = parseYesNo(text);
  return a === "yes" ? "done" : a === "no" ? "unsure" : "unknown";
}

export function parseDeparture(text: string): DepartureIntent {
  const t = normalize(text);
  if (!t) return "unknown";
  if (any(t, ["陪我", "一起去", "家人", "載我", "接我", "不敢自己", "女兒", "兒子", "孫"])) return "companion";
  if (any(t, UNSURE) || any(t, ["不好", "不想", "不要", "不去", "不舒服", "不行"])) return "unsure";
  if (any(t, ["好", "知道", "收到", "了解", "出發", "出門", "走吧", "可以"])) return "ack";
  return "unknown";
}

export function parseYesNo(text: string): YesNo {
  const t = normalize(text);
  if (!t) return "unknown";
  if (any(t, UNSURE) || any(t, ["是不是", "要不要", "好不好", "對不起", "不好意思"])) return "unknown";
  if (any(t, ["不是", "不對", "不要", "不用", "不去", "不想", "不好", "不行", "不可以", "沒有", "不拍", "別的", "其他", "換一個", "錯了", "取消", "算了"]) || t === "不") return "no";
  // 必須用肯定詞開頭。「我要去別的地方」「好痛」不能被當成答應
  if (/^(是|對|沒錯|就是|可以|走吧|出發|嗯)/.test(t)) return "yes";
  if (/^(好|要|行)(的|啊|喔|哦|呀|啦|吧|了|去|拍|走|出發)*$/.test(t)) return "yes";
  return "unknown";
}

export function parseNav(text: string): NavIntent {
  const t = normalize(text);
  if (any(t, ["迷路", "不知道在哪", "不知道我在哪", "找不到路", "這是哪裡", "這裡是哪"])) return "lost";
  if (any(t, ["再說", "再講", "再念", "重複", "聽不清楚", "沒聽到", "什麼"])) return "repeat";
  if (any(t, ["上一步", "剛剛那步"])) return "back";
  if (any(t, ["不走了", "不去了", "停止", "結束", "取消"])) return "stop";
  if (any(t, ["還沒", "等一下"])) return "unknown";
  if (any(t, ["好了", "下一步", "走到了", "到了", "過了", "然後呢", "繼續"]) || t === "好") return "next";
  return "unknown";
}

/** 聊天中聽到這些話，要主動問長者需不需要幫忙 */
export function needsHelp(text: string): boolean {
  const t = normalize(text);
  if (any(t, ["救命", "跌倒了", "我跌倒", "摔倒", "胸口痛", "胸痛", "胸悶", "喘不過氣", "不能呼吸", "頭很暈", "流血", "不想活", "想死", "活著沒意思", "昏倒"])) return true;
  return t.includes("不舒服") && !any(t, ["沒有不舒服", "沒不舒服", "不會不舒服"]);
}
