import { Apple, Bike, Cat, Coffee, Fish, Flower2, Shirt, Umbrella, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { say, stopPageVoice } from "../lib/voice.ts";
import { useMaterials } from "./Memory.tsx";
import { Page } from "./Shell.tsx";

/** 認知小遊戲：沒有計時、沒有分數、不會失敗，慢慢玩就好 */
export function GamePage() {
  const { kind } = useParams();
  return kind === "puzzle" ? <Puzzle /> : <Match />;
}
const Back = () => <Link className="btn btn-plain" to="/elder/calendar">回行事曆</Link>;

function shuffle<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/* ---------- 配對：所有卡片都翻開，找出一對一對 ---------- */
const PICTURES: [string, LucideIcon][] = [["蘋果", Apple], ["雨傘", Umbrella], ["腳踏車", Bike], ["茶杯", Coffee], ["花", Flower2], ["貓", Cat], ["魚", Fish], ["衣服", Shirt]];
const NUMERALS = ["一", "二", "三", "四", "五", "六", "七", "八", "九"];
type Card = { key: string; pair: number; text: string; Icon?: LucideIcon };

function deal(mode: "picture" | "number"): Card[] {
  if (mode === "picture") {
    return shuffle(shuffle(PICTURES).slice(0, 4).flatMap(([text, Icon], pair) => [0, 1].map((n) => ({ key: `${pair}-${n}`, pair, text, Icon }))));
  }
  return shuffle(shuffle(NUMERALS.map((c, i) => [String(i + 1), c] as const)).slice(0, 4).flatMap(([d, c], pair) => [{ key: `${pair}-d`, pair, text: d }, { key: `${pair}-c`, pair, text: c }]));
}

function Match() {
  const [mode, setMode] = useState<"picture" | "number">("picture");
  const [round, setRound] = useState(0);
  const cards = useMemo(() => deal(mode), [mode, round]);
  const [picked, setPicked] = useState<string | null>(null);
  const [found, setFound] = useState<number[]>([]);
  const [line, setLine] = useState("");
  const done = found.length === 4;
  useEffect(() => {
    setPicked(null);
    setFound([]);
    const text = mode === "picture" ? "我們一起玩配對。找出兩張一樣的圖，先點一張，再點另一張。慢慢來，不用急。" : "我們一起玩數字配對。數字和國字是一對，例如 3 和「三」。先點一張，再點另一張。";
    setLine(text);
    void say(text);
  }, [mode, round]);
  useEffect(() => stopPageVoice, []);
  const tell = (t: string) => { setLine(t); void say(t); };
  const tap = (c: Card) => {
    if (found.includes(c.pair)) return;
    if (!picked || picked === c.key) return setPicked(picked === c.key ? null : c.key);
    const first = cards.find((x) => x.key === picked)!;
    setPicked(null);
    if (first.pair !== c.pair) return tell(mode === "picture" ? `「${first.text}」和「${c.text}」不一樣，再看看。` : `${first.text}和${c.text}不是一對，再看看。`);
    const all = [...found, c.pair];
    setFound(all);
    tell(all.length === 4 ? "全部配好了，好厲害！要再玩一次嗎？" : `對了！${mode === "picture" ? `兩張都是${c.text}` : `${cards.find((x) => x.pair === c.pair && /\d/.test(x.text))!.text}就是${cards.find((x) => x.pair === c.pair && !/\d/.test(x.text))!.text}`}。`);
  };
  return (
    <Page title={mode === "picture" ? "配對遊戲：找一樣的圖" : "配對遊戲：數字和國字"} className="game" side={<Back />}>
      <div className="match" role="group" aria-label="卡片">
        {cards.map((c) => {
          const ok = found.includes(c.pair);
          return (
            <button key={c.key} className={`card ${ok ? "ok" : ""}`} aria-pressed={picked === c.key} aria-label={`${c.text}${ok ? "，配好了" : ""}`} onClick={() => tap(c)}>
              {c.Icon && <c.Icon aria-hidden />}<span>{c.text}</span>{ok && <small>配好了</small>}
            </button>
          );
        })}
      </div>
      <div className="game-side">
        <p className="game-line" aria-live="polite">{line}</p>
        <p className="note">找到 {found.length} 對，共 4 對</p>
        <button className={`btn ${done ? "btn-yes" : "btn-plain"}`} onClick={() => setRound(round + 1)}>{done ? "再玩一次" : "換一組"}</button>
        <div className="row" role="group" aria-label="換一種玩法">
          <button className="btn btn-choice" aria-pressed={mode === "picture"} onClick={() => setMode("picture")}>圖案</button>
          <button className="btn btn-choice" aria-pressed={mode === "number"} onClick={() => setMode("number")}>數字</button>
        </div>
      </div>
    </Page>
  );
}

/* ---------- 拼圖：六塊，點兩塊就交換 ---------- */
const COLS = 3, ROWS = 2, N = COLS * ROWS;
/** 沒有照片時用的圖：簡單的山、太陽和房子 */
const FALLBACK = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 200"><rect width="300" height="200" fill="#bfe3f2"/><circle cx="240" cy="50" r="28" fill="#f5c518"/><path d="M0 150 90 60l70 90z" fill="#5c8f4a"/><path d="M110 150l80-70 110 70z" fill="#2f6b1e"/><rect y="150" width="300" height="50" fill="#8bbf5a"/><rect x="40" y="120" width="50" height="40" fill="#b54800"/><path d="M34 122h62l-31-26z" fill="#7a4207"/><rect x="58" y="138" width="14" height="22" fill="#fff"/></svg>')}`;

function solvedOrder(o: number[]) { return o.every((p, i) => p === i); }
function scramble(): number[] {
  for (;;) {
    const o = shuffle([...Array(N).keys()]);
    if (!solvedOrder(o)) return o;
  }
}

function Puzzle() {
  const photos = useMaterials().data?.filter((m) => m.media === "photo") ?? [];
  const [pick, setPick] = useState(0);
  const photo = photos.length ? photos[pick % photos.length] : null;
  const src = photo ? `/api/files/${photo.fileId}` : FALLBACK;
  const [order, setOrder] = useState(scramble);
  const [sel, setSel] = useState<number | null>(null);
  const [peek, setPeek] = useState(false);
  const [line, setLine] = useState("");
  const done = solvedOrder(order);
  useEffect(() => {
    const t = "我們一起玩拼圖。點一塊，再點另一塊，兩塊就會交換位置。慢慢來，不用急。";
    setLine(t);
    void say(t);
    return stopPageVoice;
  }, []);
  const restart = (nextPhoto: boolean) => {
    if (nextPhoto) setPick(pick + 1);
    setOrder(scramble());
    setSel(null);
    setLine("重新排好了，慢慢拼。");
  };
  const tap = (slot: number) => {
    if (done) return;
    if (sel === null || sel === slot) return setSel(sel === slot ? null : slot);
    const o = [...order];
    [o[sel], o[slot]] = [o[slot]!, o[sel]!];
    setOrder(o);
    setSel(null);
    if (solvedOrder(o)) { setLine("拼好了，好厲害！"); void say("拼好了，好厲害！"); }
    else setLine(`有 ${o.filter((p, i) => p === i).length} 塊已經放對了。`);
  };
  return (
    <Page title="拼圖" className="game" side={<Back />}>
      <div className="puzzle-wrap">
        <div className={`puzzle ${done ? "ok" : ""}`} role="group" aria-label={`拼圖，${COLS} 乘 ${ROWS} 塊`}>
          {order.map((p, slot) => (
            <button key={slot} className="piece" aria-pressed={sel === slot} aria-label={`第 ${slot + 1} 格${p === slot ? "，放對了" : ""}`} onClick={() => tap(slot)}>
              <img key={src} src={src} alt="" style={{ left: `${-(p % COLS) * 100}%`, top: `${-Math.floor(p / COLS) * 100}%` }} />
            </button>
          ))}
        </div>
        {/AI生成/.test(photo?.source ?? "") && <span className="ai-tag">AI生成・懷舊情境示意圖</span>}
      </div>
      <div className="game-side">
        <p className="game-line" aria-live="polite">{line}</p>
        {peek && <img key={src} className="puzzle-peek" src={src} alt={photo?.title ?? "完整的圖"} />}
        <button className="btn btn-plain" aria-pressed={peek} onClick={() => setPeek(!peek)}>{peek ? "收起完整的圖" : "看完整的圖"}</button>
        <button className={`btn ${done ? "btn-yes" : "btn-plain"}`} onClick={() => restart(done)}>{done ? "換一張再玩" : "重新排"}</button>
      </div>
    </Page>
  );
}
