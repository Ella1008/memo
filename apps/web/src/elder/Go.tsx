import { MODE_LABEL, normalize, parseYesNo, spokenMinutes, spokenTime } from "@memo/shared";
import { Bus, Car, Clock, Footprints, MapPin, Mic, Navigation, Volume2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { api, isOffline, message } from "../lib/api.ts";
import { useConfig } from "../lib/config.ts";
import { currentPosition, useSimulated } from "../lib/geo.ts";
import type { AskResult, Plan, Trip, TripTarget } from "../lib/types.ts";
import { listen, say, stopPageVoice } from "../lib/voice.ts";
import { usePlaces, usePlans, usePrompt } from "./hooks.ts";
import { MemoFace, VoiceState } from "./MemoFace.tsx";
import { Page } from "./Shell.tsx";

type Flow =
  | { s: "idle"; note?: string }
  | { s: "hearing" }
  | { s: "thinking"; text: string }
  | { s: "choose"; options: Extract<AskResult, { status: "choose" }>["options"]; say: string }
  | { s: "confirm"; trip: Trip; say: string }
  | { s: "starting" };
const MODE_ICON = { walk: Footprints, transit: Bus, family: Car };

export const planSpeech = (p: Plan) =>
  `${p.time ? spokenTime(p.time) : "今天"}，${p.title}，在${p.destinationName}。` +
  (p.departTime ? `${spokenTime(p.departTime)}出門。` : "") +
  `${p.mode === "family" ? "家人會來接您" : MODE_LABEL[p.mode]}，大約${spokenMinutes(p.minutes)}。` +
  p.steps.map((s, i) => `第${i + 1}步，${s.text}。`).join("");

export function GoPage() {
  const plans = usePlans();
  const places = usePlaces();
  const { data: config } = useConfig();
  const simulated = useSimulated(config?.providers.maps === "mock", !!config?.demo);
  const [params, setParams] = useSearchParams();
  const [flow, setFlow] = useState<Flow>({ s: "idle" });
  const navigate = useNavigate();

  const fail = useCallback((e: unknown) => {
    const note = isOffline(e) ? "現在沒有網路。今天的行程還是可以看步驟。" : message(e);
    setFlow({ s: "idle", note });
    void say(note);
  }, []);
  const ask = useCallback(async (text: string) => {
    setFlow({ s: "thinking", text });
    try {
      const r = await api<AskResult>("/elder/travel/ask", { body: { text } });
      if (r.status === "confirm") setFlow({ s: "confirm", trip: r.trip, say: r.say });
      else if (r.status === "choose") setFlow({ s: "choose", options: r.options, say: r.say });
      else {
        setFlow({ s: "idle", note: r.say });
        void say(r.say);
      }
    } catch (e) { fail(e); }
  }, [fail]);

  // 從首頁說「帶我去…」進來
  useEffect(() => {
    const q = params.get("ask");
    if (!q) return;
    setParams({}, { replace: true });
    void ask(q);
  }, [params]);
  useEffect(() => stopPageVoice, []);

  const hear = async () => {
    setFlow({ s: "hearing" });
    await say("您想去哪裡？");
    const t = await listen();
    if (t) await ask(t);
    else setFlow({ s: "idle", note: "我沒聽到。可以再說一次，或按下面的按鈕。" });
  };
  const pick = async (target: TripTarget, plan?: Plan) => {
    try {
      const trip = await api<Trip>("/elder/trips", { body: { target } });
      setFlow({ s: "confirm", trip, say: `您是要去${trip.destinationName}嗎？` });
    } catch (e) {
      // 沒有網路時，用早上存好的步驟帶路
      if (plan && isOffline(e)) void navigate(`/elder/nav/plan/${plan.id}`);
      else fail(e);
    }
  };
  const start = async (trip: Trip) => {
    setFlow({ s: "starting" });
    try {
      const started = await api<Trip>(`/elder/trips/${trip.id}/start`, { body: { position: simulated ? null : await currentPosition() } });
      localStorage.setItem(`memo.cache.trip.${started.id}`, JSON.stringify(started));
      void navigate(`/elder/nav/${started.id}`);
    } catch (e) { fail(e); }
  };
  const cancel = (trip: Trip) => {
    void api(`/elder/trips/${trip.id}/finish`, { body: { reason: "stopped", position: null } }).catch(() => {});
    setFlow({ s: "idle", note: "好，那您想去哪裡？" });
    void say("好。那您想去哪裡？");
  };

  if (flow.s === "confirm") return <Confirm key={flow.trip.id} flow={flow} onYes={() => void start(flow.trip)} onNo={() => cancel(flow.trip)} />;
  if (flow.s === "choose") return <Choose flow={flow} onPick={(t) => void pick(t)} onNone={() => setFlow({ s: "idle" })} />;
  if (flow.s === "thinking" || flow.s === "starting" || flow.s === "hearing") {
    return (
      <Page title="帶我出門"><div className="center-memo"><MemoFace mood={flow.s === "hearing" ? undefined : "thinking"} />
        <p className="big-line">{flow.s === "thinking" ? `您說：「${flow.text}」` : flow.s === "starting" ? "我在找路，等我一下" : "您想去哪裡？"}</p><VoiceState mood={flow.s === "hearing" ? undefined : "thinking"} /></div></Page>
    );
  }
  const today = plans.data?.filter((p) => !p.past) ?? [];
  return (
    <Page title="今天怎麼去" className="go" side={<button className="btn btn-yes btn-lg" onClick={() => void hear()}><Mic aria-hidden />說要去哪裡</button>}>
      {flow.note && <p className="note" role="status">{flow.note}</p>}
      <div className="plans">
        {today.map((p) => <PlanCard key={p.id} plan={p} onGo={() => void pick({ kind: "event", eventId: p.eventId }, p)} />)}
        {plans.isSuccess && today.length === 0 && <p className="empty">今天沒有要出門的行程。想去哪裡，可以跟我說。</p>}
        {plans.isPending && <p className="empty">我在看今天的行程…</p>}
        {plans.isError && <p className="empty">現在看不到行程。需要出門時，請先打電話給家人。</p>}
      </div>
      <h2 className="sub">常去的地方</h2>
      <div className="place-row">
        {places.data?.map((p) => <button key={p.id} className={`btn btn-place place-${p.type}`} onClick={() => void pick({ kind: "place", placeId: p.id })}>{p.type === "home" ? "帶我回家" : p.name}</button>)}
      </div>
    </Page>
  );
}

function PlanCard({ plan: p, onGo }: { plan: Plan; onGo: () => void }) {
  const Icon = MODE_ICON[p.mode];
  return (
    <article className="plan" data-testid="plan">
      <div className="plan-when"><strong>{p.time ? spokenTime(p.time) : "今天"}</strong><span>到{p.destinationName}</span><em>{p.title}</em></div>
      <ul className="plan-facts">
        {p.departTime && <li><Clock aria-hidden /><span><b data-testid="depart">{spokenTime(p.departTime)}</b> 出門</span></li>}
        <li><Icon aria-hidden /><span>{p.summary}</span></li>
        {p.steps[0] && <li><Navigation aria-hidden /><span>{p.steps[0].text}{p.steps.length > 1 && `⋯⋯共 ${p.steps.length} 步`}</span></li>}
      </ul>
      <div className="plan-buttons">
        <button className="btn btn-yes btn-lg" onClick={onGo}><Navigation aria-hidden />開始帶路</button>
        <button className="btn btn-plain btn-lg" onClick={() => void say(planSpeech(p))}><Volume2 aria-hidden />念給我聽</button>
        <a className="btn btn-plain btn-lg" href={p.mapUrl} target="_blank" rel="noreferrer"><MapPin aria-hidden />Google 地圖</a>
      </div>
    </article>
  );
}

function Confirm({ flow, onYes, onNo }: { flow: Extract<Flow, { s: "confirm" }>; onYes: () => void; onNo: () => void }) {
  usePrompt(`confirm-${flow.trip.id}`, flow.say, (t) => {
    const a = parseYesNo(t);
    if (a === "unknown") return false;
    (a === "yes" ? onYes : onNo)();
  });
  return (
    <Page title="是這裡嗎？">
      <div className="confirm">
        <MemoFace /><p className="big-line" data-testid="confirm-say">{flow.say}</p><p className="confirm-address">{flow.trip.address}</p>
        <div className="row"><button className="btn btn-xl btn-yes" onClick={onYes}>是，帶我去</button><button className="btn btn-xl btn-plain" onClick={onNo}>不是</button></div><VoiceState />
      </div>
    </Page>
  );
}

const ORDER = ["第一", "第二", "第三", "第四"];
function Choose({ flow, onPick, onNone }: { flow: Extract<Flow, { s: "choose" }>; onPick: (t: TripTarget) => void; onNone: () => void }) {
  usePrompt(`choose-${flow.options.map((o) => o.name).join()}`, flow.say, (t) => {
    const s = normalize(t);
    const hits = flow.options.filter((o, i) => s.includes(normalize(o.name)) || s.includes(ORDER[i]!));
    if (hits.length === 1) return onPick(hits[0]!.target);
    if (parseYesNo(t) === "no") return onNone();
    return false;
  });
  return (
    <Page title="是哪一個？">
      <p className="big-line">{flow.say}</p>
      <div className="choices">{flow.options.map((o) => <button key={o.name + o.detail} className="btn btn-xl btn-plain" onClick={() => onPick(o.target)}>{o.name}<small>{o.detail}</small></button>)}
        <button className="btn btn-xl btn-link" onClick={onNone}>都不是</button></div><VoiceState />
    </Page>
  );
}
