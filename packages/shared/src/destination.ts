import { normalize } from "./intents.ts";

export type PlaceType = "hospital" | "community" | "restaurant" | "friend" | "home" | "other";

export interface Candidate {
  /** place:<id> 或 event:<id> */
  key: string;
  name: string;
  type: PlaceType;
  /** 額外的比對用文字：備註、行程標題 */
  hints: string[];
  /** 今日行程的時間；常去地點為 null */
  eventTime: string | null;
  /** 對應的常去地點，行程與地點指向同一處時用來去重 */
  placeId: string | null;
}

export type DestinationResult =
  | { status: "matched"; key: string }
  | { status: "ambiguous"; keys: string[] }
  | { status: "not_found"; query: string | null }
  | { status: "not_navigation" };

const NEGATED = /(不想|不要|不用|不去|別|不回|沒有要|不必)/;
const GO = /(帶我|我要去|我想去|要去|想去|去找|怎麼去|怎麼走|回家|去看|帶路|出發|我要找|我想找|載我|去)/;

const TYPE_WORDS: Record<Exclude<PlaceType, "other">, string[]> = {
  hospital: ["看醫生", "醫院", "診所", "回診", "看病", "門診", "拿藥", "醫師"],
  community: ["社區", "活動中心", "據點", "上課", "唱歌班", "運動班", "活動"],
  restaurant: ["吃飯", "吃東西", "餐廳", "吃麵", "小吃", "吃午餐", "吃晚餐", "吃早餐"],
  friend: ["找朋友", "朋友家", "老朋友"],
  home: ["回家", "我家", "家裡", "住的地方"],
};

/** 從一句話抽出「去哪裡」的那段詞 */
export function destinationPhrase(text: string): string | null {
  const t = normalize(text);
  const m = t.match(/(?:帶我去找|帶我去|帶我到|我要去找|我要去|我想去找|我想去|要去|想去|去找|我要找|我想找|去)(.+)$/);
  const phrase = m?.[1]?.replace(/(怎麼走|怎麼去|好不好|好嗎|可以嗎|吧|啦|喔|哦|啊)+$/, "") ?? "";
  return phrase.length >= 2 ? phrase : null;
}

/** 看起來像地點（可以拿去地圖搜尋），而不是人名或動作 */
export function looksLikePlace(phrase: string | null): phrase is string {
  return !!phrase && /(醫院|診所|公園|市場|超市|車站|捷運站|郵局|銀行|廟|宮|寺|教會|圖書館|學校|國小|國中|餐廳|小吃|麵店|咖啡|中心|藥局|百貨|夜市|公所|里辦公處|路|街)/.test(phrase);
}

function nameScore(t: string, c: Candidate): number {
  const name = normalize(c.name);
  if (name.length >= 2 && t.includes(name)) return 100;
  // 「王阿姨」對應「王阿姨家」
  const trimmed = name.replace(/(的家|家|醫院|診所|餐廳|中心)$/, "");
  if (trimmed.length >= 2 && t.includes(trimmed)) return 90;
  for (const h of c.hints) {
    const hint = normalize(h);
    if (hint.length >= 2 && t.includes(hint)) return 80;
  }
  return 0;
}

/**
 * 規則版解析：Mock 模式與 Claude 失敗時使用。
 * 先比對名稱，再比對類型；同分就回 ambiguous，不猜。
 */
export function matchDestination(text: string, candidates: Candidate[]): DestinationResult {
  const t = normalize(text);
  if (!t || NEGATED.test(t) || !GO.test(t)) return { status: "not_navigation" };

  const named = candidates.map((c) => ({ c, s: nameScore(t, c) })).filter((x) => x.s > 0);
  if (named.length) {
    const top = Math.max(...named.map((x) => x.s));
    return decide(named.filter((x) => x.s === top).map((x) => x.c));
  }

  for (const [type, words] of Object.entries(TYPE_WORDS)) {
    if (!words.some((w) => t.includes(w))) continue;
    const ofType = candidates.filter((c) => c.type === type);
    if (ofType.length === 0) break;
    // 今天有約的地方優先：「帶我去看醫生」在回診日就是那間醫院
    const today = ofType.filter((c) => c.eventTime !== null);
    return decide(today.length ? today : ofType);
  }
  return { status: "not_found", query: destinationPhrase(text) };
}

function decide(list: Candidate[]): DestinationResult {
  const seen = new Map<string, Candidate>();
  for (const c of list) {
    const id = c.placeId ?? c.key;
    const prev = seen.get(id);
    // 同一處同時是地點與今日行程時，留下行程（帶有時間資訊）
    if (!prev || (prev.eventTime === null && c.eventTime !== null)) seen.set(id, c);
  }
  const unique = [...seen.values()];
  if (unique.length === 1) return { status: "matched", key: unique[0]!.key };
  return { status: "ambiguous", keys: unique.slice(0, 4).map((c) => c.key) };
}
