import { SOS_LABEL, type LatLng } from "@memo/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Ambulance, HeartHandshake, HeartPulse, MessageSquareText, PersonStanding, Phone, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { api, isOffline } from "../lib/api.ts";
import { currentPosition } from "../lib/geo.ts";
import { say, stopPageVoice } from "../lib/voice.ts";
import { useContacts } from "./hooks.ts";
import { Page } from "./Shell.tsx";

type Kind = keyof typeof SOS_LABEL;
interface Delivery { id: string; recipient: string; channel: "inapp" | "sms" | "line" | "email"; status: "sending" | "sent" | "failed"; simulated: boolean; error: string | null }
const CHANNEL = { inapp: "後台", sms: "簡訊", line: "LINE", email: "Email" } as const;
const tel = (p: string) => p.replace(/[^\d+]/g, "");

export function HelpPage() {
  const [kind, setKind] = useState<Kind | null>(null);
  const [confirm119, setConfirm119] = useState(false);
  const navigate = useNavigate();
  if (kind) return <Page title={SOS_LABEL[kind]}><HelpStatus kind={kind} tripId={null} onClose={() => void navigate("/elder")} /></Page>;
  if (confirm119) {
    return (
      <Page title="確定要打 119 嗎？">
        <div className="confirm119">
          <TriangleAlert aria-hidden />
          <p>有生命危險、很不舒服時才打。我也會同時通知家人。</p>
          <div className="row">
            {/* 使用者再按一次才會撥號，程式不會自動撥打 119 */}
            <a className="btn btn-xl btn-danger" href="tel:119" onClick={() => setKind("call_119")}><Phone aria-hidden />確定，打 119</a>
            <button className="btn btn-xl btn-plain" onClick={() => setConfirm119(false)}>先不要</button>
          </div>
        </div>
      </Page>
    );
  }
  return (
    <Page title="您需要什麼幫忙？">
      <div className="help-grid">
        <button className="tile tone-rose" onClick={() => setKind("unwell")}><HeartPulse aria-hidden /><span>我不舒服</span></button>
        <button className="tile tone-ochre" onClick={() => setKind("fall")}><PersonStanding aria-hidden /><span>我跌倒了</span></button>
        <button className="tile tone-green" onClick={() => setKind("need_family")}><HeartHandshake aria-hidden /><span>請家人來</span></button>
        <button className="tile tone-red" onClick={() => setConfirm119(true)}><Ambulance aria-hidden /><span>打 119</span></button>
      </div>
    </Page>
  );
}

/** 送出求助並顯示每一則通知的狀態；電話與簡訊按鈕不依賴網路 */
export function HelpStatus({ kind, tripId, position, onClose }: { kind: Kind; tripId: string | null; position?: LatLng | null; onClose: () => void }) {
  const contacts = useContacts();
  const [at, setAt] = useState<LatLng | null>(position ?? null);
  const send = useMutation({
    mutationFn: async () => {
      const p = position ?? (kind === "lost" || kind === "share_location" ? await currentPosition() : null);
      setAt(p);
      return api<{ id: string }>("/elder/sos", { body: { kind, position: p, tripId } });
    },
    // 求助一定要盡力送到
    retry: 5,
    retryDelay: 3000,
    networkMode: "always",
    onSuccess: () => void say("我已經通知家人了。您先坐下來，等一下。"),
  });
  useEffect(() => {
    send.mutate();
    void say(kind === "lost" ? "沒關係，先停在安全的地方。我馬上告訴家人您在哪裡。" : "好，我馬上通知家人。");
    return stopPageVoice;
  }, []);
  const status = useQuery({ queryKey: ["sos", "notifications", send.data?.id], enabled: !!send.data, queryFn: () => api<Delivery[]>(`/elder/sos/${send.data!.id}`) });
  const people = contacts.data?.filter((c) => c.phone) ?? [];
  const sms = encodeURIComponent(`我需要幫忙（${SOS_LABEL[kind]}）。${at ? `我在這裡：https://www.google.com/maps/search/?api=1&query=${at.lat},${at.lng}` : "請打電話給我。"}`);
  return (
    <div className="help-status">
      <section>
        <h2>{send.isSuccess ? "已經通知家人" : send.failureCount > 0 && isOffline(send.failureReason) ? "現在沒有網路，請直接打電話" : "正在通知家人…"}</h2>
        <ul className="deliveries" aria-live="polite">
          {status.data?.filter((d) => d.channel !== "inapp").map((d) => (
            <li key={d.id} className={`is-${d.status}`}>
              <span>{d.recipient}</span><span>{CHANNEL[d.channel]}</span>
              <b>{d.status === "sending" ? "送出中" : d.status === "sent" ? "已送出" : `沒送成功（${d.error}）`}{d.simulated && <span className="tag">模擬</span>}</b>
            </li>
          ))}
        </ul>
      </section>
      <section className="calls">
        {people.slice(0, 2).map((c) => (
          <div key={c.id} className="call-row">
            <a className="btn btn-xl btn-yes" href={`tel:${tel(c.phone)}`}><Phone aria-hidden />打給{c.relation}</a>
            <a className="btn btn-xl btn-plain" href={`sms:${tel(c.phone)}?&body=${sms}`}><MessageSquareText aria-hidden />傳簡訊</a>
          </div>
        ))}
        <button className="btn btn-xl btn-plain" onClick={onClose}>我沒事了</button>
      </section>
    </div>
  );
}
