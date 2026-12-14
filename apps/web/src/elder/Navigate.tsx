import { googleMapsAppUrl, initialNav, onFix, parseNav, type Fix, type NavState } from "@memo/shared";
import { useQuery } from "@tanstack/react-query";
import { Check, CircleStop, ExternalLink, MapPin, RotateCcw, TriangleAlert, Undo2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { api, cached } from "../lib/api.ts";
import { useConfig } from "../lib/config.ts";
import { simWalk, useSimulated, watchDevice, watchSimulated, type GeoStatus } from "../lib/geo.ts";
import { connection } from "../lib/live.ts";
import type { Plan, Trip } from "../lib/types.ts";
import { say, stopPageVoice } from "../lib/voice.ts";
import { MapView } from "../ui/MapView.tsx";
import { HelpStatus } from "./Help.tsx";
import { usePrompt } from "./hooks.ts";
import { MemoFace, VoiceState } from "./MemoFace.tsx";
import { Page } from "./Shell.tsx";

const POSITION_EVERY = 10_000;
const REPLAN_EVERY = 20_000;

function offlineTrip(planId: string): Trip {
  const p = (JSON.parse(localStorage.getItem("memo.cache.plans") ?? "[]") as Plan[]).find((x) => x.id === planId);
  if (!p) throw new Error("沒有存到這個行程的步驟");
  return { id: "", destinationName: p.destinationName, destination: p.destination, address: p.address, mode: p.mode, status: "navigating", steps: p.steps, path: p.path, warnings: [], minutes: p.minutes, currentStep: 0, replans: 0 };
}

export function NavigatePage() {
  const { id = "", planId } = useParams();
  const q = useQuery({
    queryKey: ["trip", id, planId], staleTime: Infinity, retry: false,
    queryFn: () => (planId ? Promise.resolve(offlineTrip(planId)) : cached(`trip.${id}`, () => api<Trip>(`/elder/trips/${id}`))),
  });
  if (q.isPending) return <Page title="帶路"><p className="empty">我在找路…</p></Page>;
  if (!q.data || q.data.status === "arrived" || q.data.status === "stopped") return <Page title="帶路"><p className="empty">這趟路已經結束了。想去哪裡，可以回首頁按「帶我出門」。</p></Page>;
  return <Guide initial={q.data} />;
}

function Guide({ initial }: { initial: Trip }) {
  const { data: config } = useConfig();
  const simulated = useSimulated(config?.providers.maps === "mock", !!config?.demo);
  const net = connection.use();
  const navigate = useNavigate();
  const [trip, setTrip] = useState(initial);
  const [nav, setNav] = useState<NavState>({ ...initialNav, step: Math.min(initial.currentStep, Math.max(0, initial.steps.length - 1)) });
  const [geo, setGeo] = useState<GeoStatus>("waiting");
  const [fix, setFix] = useState<Fix | null>(null);
  const [help, setHelp] = useState<"lost" | "share_location" | null>(null);
  const [notice, setNotice] = useState("");
  const [again, setAgain] = useState(0);
  const navRef = useRef(nav);
  const fixRef = useRef<Fix | null>(null);
  const lastPost = useRef(0);
  const lastReplan = useRef(0);
  const update = (n: NavState) => { navRef.current = n; setNav(n); };

  const total = trip.steps.length;
  const step = trip.steps[nav.step];
  const goTo = (n: number) => update({ ...navRef.current, step: Math.max(0, Math.min(total - 1, n)) });

  const finish = (reason: "arrived" | "stopped") => {
    if (trip.id) void api(`/elder/trips/${trip.id}/finish`, { body: { reason, position: fixRef.current && { lat: fixRef.current.lat, lng: fixRef.current.lng } } }).catch(() => {});
    localStorage.removeItem(`memo.cache.trip.${trip.id}`);
  };
  const replan = async (at: Fix) => {
    if (Date.now() - lastReplan.current < REPLAN_EVERY) return;
    lastReplan.current = Date.now();
    try {
      if (!trip.id) throw new Error("offline");
      const r = await api<{ ok: boolean; say: string; trip: Trip }>(`/elder/trips/${trip.id}/replan`, { body: { lat: at.lat, lng: at.lng } });
      setNotice(r.say);
      if (r.ok) {
        simWalk.set({ offRoute: false });
        localStorage.setItem(`memo.cache.trip.${trip.id}`, JSON.stringify(r.trip));
        update(initialNav);
        setTrip(r.trip);
      } else void say(r.say);
    } catch {
      const text = "好像走到別的路了。先停在安全的地方，可以按「我迷路了」找家人。";
      setNotice(text);
      void say(text);
    }
  };

  /* 定位 → 導航引擎 */
  const handle = useRef((_: Fix) => {});
  handle.current = (f) => {
    setFix(f);
    fixRef.current = f;
    const r = onFix(navRef.current, { steps: trip.steps, path: trip.path, destination: trip.destination }, f);
    if (r.state !== navRef.current) update(r.state);
    if (r.signal === "arrived") finish("arrived");
    if (r.signal === "advance") setNotice("");
    if (r.signal === "off_route") void replan(f);
    if (trip.id && !r.state.arrived && Date.now() - lastPost.current > POSITION_EVERY) {
      lastPost.current = Date.now();
      void api(`/elder/trips/${trip.id}/position`, { body: { ...f, step: r.state.step } }).catch(() => {});
    }
  };
  useEffect(() => {
    if (nav.arrived) return;
    const w = simulated ? watchSimulated(trip.path, (f) => handle.current(f), setGeo) : watchDevice((f) => handle.current(f), setGeo);
    return () => w.stop();
  }, [simulated, trip.path, nav.arrived]);
  useEffect(() => () => stopPageVoice(), []);

  /* 每一步念一次，然後聽「好了／再說一次」 */
  const last = nav.step === total - 1;
  const speech = nav.arrived
    ? `到了，這裡就是${trip.destinationName}。您走得很好。`
    : step
      ? `${notice ? `${notice}` : ""}第${nav.step + 1}步。${step.text}。${last ? "快到了。" : "走到了，請跟我說「好了」。"}`
      : `我現在找不到路線。目的地是${trip.destinationName}。請先打電話給家人。`;
  usePrompt(help ? null : nav.arrived ? "arrived" : `${trip.replans}-${nav.step}-${again}`, speech, nav.arrived ? undefined : (t) => {
    const i = parseNav(t);
    if (i === "next") last ? setNotice("就快到了，再往前走一點點。") : goTo(nav.step + 1);
    else if (i === "repeat") setAgain((n) => n + 1);
    else if (i === "back") goTo(nav.step - 1);
    else if (i === "lost") setHelp("lost");
    else if (i === "stop") stop();
    else return false;
  });
  const stop = () => { finish("stopped"); void navigate("/elder/go"); };

  const markers = useMemo(() => [
    ...(trip.destination ? [{ ...trip.destination, kind: "dest" as const, label: trip.destinationName }] : []),
    ...(fix ? [{ lat: fix.lat, lng: fix.lng, kind: "me" as const, label: "我" }] : []),
  ], [trip, fix]);

  if (help) return <Page title={help === "lost" ? "我迷路了" : "告訴家人我在哪裡"}><HelpStatus kind={help} tripId={trip.id || null} position={fix && { lat: fix.lat, lng: fix.lng }} onClose={() => setHelp(null)} /></Page>;
  if (nav.arrived) {
    return (
      <Page title="到了！"><div className="center-memo" data-testid="arrived"><MemoFace /><p className="big-line">這裡就是{trip.destinationName}</p>
        <div className="row"><button className="btn btn-xl btn-yes" onClick={() => void navigate("/elder")}>好</button><button className="btn btn-xl btn-plain" onClick={() => void navigate(`/elder/go?ask=${encodeURIComponent("我想回家")}`)}>等一下帶我回家</button></div></div></Page>
    );
  }
  const noGeo = geo === "denied" || geo === "unavailable";
  return (
    <div className="guide">
      <section className="guide-map">
        {trip.path.length > 1 || trip.destination
          ? <MapView browserKey={net.online ? (config?.mapsBrowserKey ?? null) : null} markers={markers} path={trip.path} follow={fix} label={`往${trip.destinationName}的地圖`} />
          : <div className="map map-empty"><p>地圖現在看不到。照右邊的步驟走就可以。</p></div>}
        <a className="btn btn-map-app" href={googleMapsAppUrl(trip.destination, trip.address, trip.mode)} target="_blank" rel="noreferrer"><ExternalLink aria-hidden />用 Google 地圖 App 帶路</a>
        {simulated && <span className="tag sim">模擬走路中</span>}
      </section>
      <section className="guide-step" aria-live="polite">
        <p className="guide-dest">去{trip.destinationName}{trip.minutes ? `　大約 ${trip.minutes} 分鐘` : ""}</p>
        {(noGeo || !net.online) && <p className="note warn">{!net.online ? "現在沒有網路，先照之前存好的步驟走。" : geo === "denied" ? "米莫不能看您的位置。走到了，請跟我說「好了」。" : "現在抓不到位置。走到了，請跟我說「好了」。"}</p>}
        {notice && <p className="note">{notice}</p>}
        {step ? (
          <>
            <p className="guide-count" data-testid="step-count">第 {nav.step + 1} / {total} 步</p>
            <p className="guide-text" data-testid="step-text">{step.text}</p>
          </>
        ) : <p className="guide-text">我現在找不到路線。請先打電話給家人，或用 Google 地圖 App。</p>}
        {trip.warnings.length > 0 && <p className="guide-warn">{trip.warnings.join(" ")}</p>}
        <div className="guide-main">
          <button className="btn btn-xl btn-yes" disabled={!step || last} onClick={() => goTo(nav.step + 1)}><Check aria-hidden />{last ? "快到了" : "好了，下一步"}</button>
          <button className="btn btn-lg btn-plain" onClick={() => setAgain((n) => n + 1)}><RotateCcw aria-hidden />再說一次</button>
          <button className="btn btn-lg btn-plain" disabled={nav.step === 0} onClick={() => goTo(nav.step - 1)}><Undo2 aria-hidden />上一步</button>
        </div>
        <VoiceState />
      </section>
      <footer className="guide-foot">
        <button className="btn btn-lg btn-danger" onClick={() => setHelp("lost")}><TriangleAlert aria-hidden />我迷路了</button>
        <button className="btn btn-lg btn-plain" onClick={() => setHelp("share_location")}><MapPin aria-hidden />告訴家人我在哪裡</button>
        <button className="btn btn-lg btn-plain" onClick={stop}><CircleStop aria-hidden />不走了</button>
      </footer>
    </div>
  );
}
