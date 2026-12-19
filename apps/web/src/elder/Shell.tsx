import { longDate, twDate, twTimeSeconds, type ServerEvent } from "@memo/shared";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BatteryCharging, BatteryFull, BatteryLow, BatteryMedium, Camera, CameraOff, House, LifeBuoy, Mic, MicOff, WifiOff } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router";
import { useNow } from "../lib/clock.ts";
import { connection, useLive } from "../lib/live.ts";
import { say, voice } from "../lib/voice.ts";
import { banner, camera, OCCURRENCE_KEY, useContacts, useMe } from "./hooks.ts";
import { useOpeningBrief } from "./Brief.ts";
import { MemoFace } from "./MemoFace.tsx";
import { OccurrenceOverlay } from "./OccurrenceOverlay.tsx";

export function ElderShell() {
  const qc = useQueryClient();
  const { pathname } = useLocation();
  useLive("elder", true, (e: ServerEvent) => {
    if (e.type === "occurrence") qc.setQueryData(OCCURRENCE_KEY, e.occurrence);
    if (e.type === "say") {
      banner.set({ text: e.text });
      void say(e.text);
      setTimeout(() => banner.get().text === e.text && banner.set({ text: "" }), 12_000);
    }
  });
  // 先把家人的電話存在這台裝置上，之後就算沒有網路，求助畫面還是打得出電話
  useContacts();
  // 叫醒之後（聲音可以出來了）才念今天一整天的行程
  const [awake, setAwake] = useState(() => navigator.userActivation?.hasBeenActive !== false);
  const wake = useCallback(() => setAwake(true), []);
  useOpeningBrief(awake);
  const b = banner.use();
  return (
    <div className="stage">
      <Header home={pathname === "/elder"} />
      <main className="stage-main"><Outlet /></main>
      {b.text && <div className="banner" role="status"><MemoFace className="banner-face" /><p>{b.text}</p></div>}
      <WakeUp onWake={wake} />
      <OccurrenceOverlay />
    </div>
  );
}

/** 回到剛才那一頁；直接打開這一頁、沒有上一頁時，回到上一層 */
function BackButton() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const back = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    void (idx > 0 ? navigate(-1) : navigate(pathname.startsWith("/elder/memory/") ? "/elder/memory" : "/elder"));
  };
  return <button className="btn btn-home" onClick={back}><ArrowLeft aria-hidden />回上一頁</button>;
}

function Header({ home }: { home: boolean }) {
  const me = useMe();
  const t = useNow();
  const v = voice.use();
  const cam = camera.use();
  const net = connection.use();
  const battery = me.data?.battery ?? null;
  const charging = me.data?.dock === "charging";
  const Battery = charging ? BatteryCharging : battery === null || battery > 60 ? BatteryFull : battery > 20 ? BatteryMedium : BatteryLow;
  return (
    <header className="bar">
      {home ? <p className="bar-name"><MemoFace className="bar-face" mood="idle" />{me.data?.nickname ?? "您好"}</p> : <div className="bar-nav"><BackButton /><Link className="btn btn-home" to="/elder"><House aria-hidden />回首頁</Link></div>}
      <div className="bar-clock">
        <span>{longDate(twDate(t))}</span>
        <time dateTime={t.toISOString()} data-testid="clock">{twTimeSeconds(t)}</time>
      </div>
      <ul className="bar-status" aria-label="米莫的狀態">
        <li className={battery !== null && battery <= 20 && !charging ? "warn" : ""}><Battery aria-hidden />{battery === null ? "—" : `${battery}%`}<small>{charging ? "充電中" : me.data?.dock === "returning" ? "去充電" : "電量"}</small></li>
        <li className={cam.on ? "live" : ""}>{cam.on ? <Camera aria-hidden /> : <CameraOff aria-hidden />}<small>{cam.on ? "鏡頭開著" : "鏡頭關著"}</small></li>
        <li className={v.listening ? "live" : ""}>{v.listening ? <Mic aria-hidden /> : <MicOff aria-hidden />}<small>{v.listening ? "正在聽" : "沒在聽"}</small></li>
        {!net.online && <li className="warn"><WifiOff aria-hidden /><small>沒有網路</small></li>}
      </ul>
      <Link className="btn btn-sos" to="/elder/help"><LifeBuoy aria-hidden />我要幫忙</Link>
    </header>
  );
}

/** 瀏覽器要求使用者碰過畫面才能出聲；重新開機後先請長者點一下 */
function WakeUp({ onWake }: { onWake: () => void }) {
  const [asleep, setAsleep] = useState(() => navigator.userActivation?.hasBeenActive === false);
  useEffect(() => {
    if (!asleep) return;
    const wake = () => { setAsleep(false); onWake(); };
    window.addEventListener("pointerdown", wake, { once: true });
    return () => window.removeEventListener("pointerdown", wake);
  }, [asleep, onWake]);
  if (!asleep) return null;
  return <button className="wake" onClick={() => { setAsleep(false); onWake(); }}><MemoFace mood="idle" /><span>點一下，叫醒米莫</span></button>;
}

/** 內頁共用版型 */
export function Page({ title, side, children, className = "" }: { title: string; side?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`page ${className}`}>
      <div className="page-head"><h1>{title}</h1>{side}</div>
      <div className="page-body" tabIndex={0}>{children}</div>
    </div>
  );
}
