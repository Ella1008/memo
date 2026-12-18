/**
 * 從長者說的話算出幾個數字，用來看長期的變化趨勢。只看趨勢，不是診斷，也不能取代醫師評估。
 * 中文沒有空格分詞，所以用「字」當單位。
 */

/** 詞彙豐富度的視窗大小（字）。固定視窗才不會因為話說得多就分數變低 */
export const RICHNESS_WINDOW = 50;
/** 兩句話用字重疊到這個程度，就算是「重複說同一件事」 */
export const REPEAT_SIMILARITY = 0.6;
/** 句子太短（例如「好」「對啊」）不算重複敘事 */
const REPEAT_MIN_CHARS = 6;
/** 說話時間太短時量不準，不算語速 */
const MIN_SPEECH_MS = 3000;

/** 只留下文字本身：去掉標點、空白與表情符號 */
export const speechChars = (text: string) => [...text.replace(/[\p{P}\p{S}\s]/gu, "")];

/** 平均每個固定長度視窗裡有幾成是不同的字（moving-average type-token ratio） */
export function richness(chars: string[], window = RICHNESS_WINDOW): number {
  if (!chars.length) return 0;
  if (chars.length <= window) return new Set(chars).size / chars.length;
  let sum = 0;
  let n = 0;
  // 每次移 5 個字，長對話也算得快
  for (let i = 0; i + window <= chars.length; i += 5) {
    sum += new Set(chars.slice(i, i + window)).size / window;
    n++;
  }
  return sum / n;
}

const bigrams = (chars: string[]) => {
  const out = new Set<string>();
  for (let i = 0; i + 1 < chars.length; i++) out.add(chars[i]! + chars[i + 1]!);
  return out;
};
/** 兩句話的相似度：相鄰兩字組合的 Jaccard 係數 */
export function similarity(a: string[], b: string[]): number {
  const x = bigrams(a), y = bigrams(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const g of x) if (y.has(g)) both++;
  return both / (x.size + y.size - both);
}

/** 和同一段聊天裡先前說過的話幾乎一樣的句子，佔可比較句子的比例 */
export function repeatRatio(utterances: string[][]): number {
  const long = utterances.filter((u) => u.length >= REPEAT_MIN_CHARS);
  if (long.length < 2) return 0;
  let repeats = 0;
  long.forEach((u, i) => {
    if (long.slice(0, i).some((prev) => similarity(prev, u) >= REPEAT_SIMILARITY)) repeats++;
  });
  return repeats / long.length;
}

export interface ChatMetricValues {
  utterances: number;
  chars: number;
  richness: number;
  repeatRatio: number;
  charsPerMinute: number | null;
}

/** speech：有量到說話時間的那些句子加總的字數與毫秒 */
export function measureChat(texts: string[], speech: { chars: number; ms: number } = { chars: 0, ms: 0 }): ChatMetricValues {
  const utterances = texts.map(speechChars).filter((u) => u.length > 0);
  const all = utterances.flat();
  return {
    utterances: utterances.length,
    chars: all.length,
    richness: richness(all),
    repeatRatio: repeatRatio(utterances),
    charsPerMinute: speech.ms >= MIN_SPEECH_MS && speech.chars > 0 ? (speech.chars / speech.ms) * 60_000 : null,
  };
}
