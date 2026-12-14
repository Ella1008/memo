import { voice } from "../lib/voice.ts";

export type FaceMood = "idle" | "listening" | "thinking" | "speaking";

/** 米莫的臉。用表情而不是文字告訴長者現在輪到誰說話 */
export function MemoFace({ mood, className = "" }: { mood?: FaceMood; className?: string }) {
  const v = voice.use();
  const m = mood ?? (v.speaking ? "speaking" : v.listening ? "listening" : "idle");
  return (
    <svg className={`face face-${m} ${className}`} viewBox="0 0 240 200" aria-hidden="true">
      <g className="face-ears"><path d="M50 72 30 14l62 28z" /><path d="M190 72l20-58-62 28z" /></g>
      <rect className="face-shell" x="20" y="34" width="200" height="150" rx="68" />
      <rect className="face-screen" x="40" y="56" width="160" height="104" rx="48" />
      <g className="face-eyes">
        {m === "thinking" ? <><path d="M74 104q12-12 24 0" /><path d="M142 104q12-12 24 0" /></> : <><ellipse cx="86" cy="102" rx="12" ry={m === "listening" ? 15 : 12} /><ellipse cx="154" cy="102" rx="12" ry={m === "listening" ? 15 : 12} /></>}
      </g>
      <g className="face-cheeks"><ellipse cx="66" cy="126" rx="11" ry="6" /><ellipse cx="174" cy="126" rx="11" ry="6" /></g>
      {m === "speaking" ? <ellipse className="face-mouth-open" cx="120" cy="130" rx="15" ry="10" /> : <path className="face-mouth" d={m === "thinking" ? "M110 131h20" : "M102 126q18 16 36 0"} />}
      {m === "listening" && <g className="face-waves"><path d="M12 92q-10 18 0 36" /><path d="M228 92q10 18 0 36" /></g>}
    </svg>
  );
}

const STATE_TEXT: Record<FaceMood, string> = { idle: "我在這裡", listening: "我在聽，請說", thinking: "我想一下", speaking: "我在說話" };
export function VoiceState({ mood }: { mood?: FaceMood }) {
  const v = voice.use();
  const m = mood ?? (v.speaking ? "speaking" : v.listening ? "listening" : "idle");
  return <p className={`voice-state is-${m}`} role="status">{STATE_TEXT[m]}</p>;
}
