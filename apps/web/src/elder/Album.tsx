import { longDate, spokenTime, twDate, twTime } from "@memo/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Camera, Trash2, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api, message } from "../lib/api.ts";
import { say, stopPageVoice } from "../lib/voice.ts";
import { PhotoStack } from "../ui/PhotoStack.tsx";
import { VoiceState } from "./MemoFace.tsx";
import { Page } from "./Shell.tsx";

export interface AlbumPhoto { id: string; fileId: string; createdAt: string; activity: string; feeling: string }
export const useAlbum = () => useQuery({ queryKey: ["album"], queryFn: () => api<AlbumPhoto[]>("/elder/photos") });

/** 「12月16日 星期三 下午3點」 */
const when = (p: AlbumPhoto) => `${longDate(twDate(new Date(p.createdAt)))}　${spokenTime(twTime(new Date(p.createdAt)))}`;
/** 念給長者聽的一句話，只說當時記下的事，不多加猜測 */
const story = (p: AlbumPhoto) => {
  const d = new Date(p.createdAt);
  const [, m, day] = twDate(d).split("-").map(Number);
  const parts = [`這是${m}月${day}日${spokenTime(twTime(d))}拍的。`];
  if (p.activity) parts.push(`那時候您${p.activity}。`);
  if (p.feeling) parts.push(`您說身體覺得${p.feeling}。`);
  return parts.join("");
};

/** 我的相簿：一次看一張大照片，旁邊寫著那天在做什麼 */
export function AlbumPage() {
  const { data } = useAlbum();
  const qc = useQueryClient();
  const [i, setI] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = data ?? [];
  const p = list[Math.min(i, list.length - 1)];
  useEffect(() => {
    setConfirm(false);
    setError("");
    if (p) void say(story(p));
    return () => stopPageVoice();
  }, [p?.id]);

  const askRemove = () => { setConfirm(true); void say("真的不要留這張照片嗎？拿掉以後就找不回來了。"); };
  const keep = () => { setConfirm(false); void say("好，這張留著。"); };
  /** 刪掉之後停在原來的位置，畫面就換成下一張 */
  const remove = async () => {
    setBusy(true);
    try {
      await api(`/elder/photos/${p!.id}`, { method: "DELETE" });
      await qc.invalidateQueries({ queryKey: ["album"] });
      void say("好，這張拿掉了。");
    } catch (e) { setError(`沒有拿掉：${message(e)}`); }
    finally { setBusy(false); setConfirm(false); }
  };

  if (!p) return (
    <Page title="我的相簿" className="album">
      <div className="center-memo">
        <p className="empty">{data ? "相簿裡還沒有照片。拍一張，米莫幫您記下來。" : "我在找照片…"}</p>
        {data && <Link className="btn btn-xl btn-yes" to="/elder/photo"><Camera aria-hidden />去拍照</Link>}
      </div>
    </Page>
  );
  return (
    <Page title="我的相簿" side={<Link className="btn btn-plain btn-lg" to="/elder/photo"><Camera aria-hidden />再拍一張</Link>} className="viewer album">
      <figure>
        <PhotoStack items={list.map((x) => ({ fileId: x.fileId, alt: `${when(x)}拍的照片` }))} index={list.indexOf(p)} />
        <figcaption><b>{when(p)}</b>{list.length > 1 && <small>第 {list.length - Math.min(i, list.length - 1)} 張，共 {list.length} 張</small>}</figcaption>
      </figure>
      <div className="viewer-side">
        <dl className="album-notes">
          <div><dt>那時候在做什麼</dt><dd>{p.activity || "沒有說"}</dd></div>
          <div><dt>身體覺得</dt><dd>{p.feeling || "沒有說"}</dd></div>
        </dl>
        {confirm ? (
          <div className="album-confirm" role="alertdialog" aria-label="確定不要留這張照片">
            <p>真的不要留這張照片嗎？<br />拿掉以後就找不回來了。</p>
            <div className="row"><button className="btn btn-lg btn-danger" disabled={busy} onClick={() => void remove()}>{busy ? "正在拿掉…" : "不要留了"}</button><button className="btn btn-lg btn-yes" disabled={busy} onClick={keep}>留著</button></div>
          </div>
        ) : (
          <div className="question-buttons">
            <button className="btn btn-lg btn-plain" onClick={() => void say(story(p))}><Volume2 aria-hidden />再念一次</button>
            <button className="btn btn-lg btn-plain" onClick={askRemove}><Trash2 aria-hidden />不要留這張</button>
            <VoiceState />
          </div>
        )}
        {error && <p className="note warn" role="alert">{error}</p>}
        {!confirm && list.length > 1 && <div className="row">
          <button className="btn btn-lg btn-plain" onClick={() => setI((Math.min(i, list.length - 1) + 1) % list.length)}><ArrowLeft aria-hidden />以前的</button>
          <button className="btn btn-lg btn-plain" onClick={() => setI((Math.min(i, list.length - 1) + list.length - 1) % list.length)}>後來的<ArrowRight aria-hidden /></button>
        </div>}
      </div>
    </Page>
  );
}
