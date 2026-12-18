import { parseSongCommand } from "@memo/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Heart, Mic, Pause, Play, SkipBack, SkipForward, Volume1, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { api } from "../lib/api.ts";
import { createPlayer, type MusicPlayer } from "../lib/music.ts";
import type { Recommendations, Song } from "../lib/types.ts";
import { listen, overlayActive, say, stopPageVoice, voice, voiceFree } from "../lib/voice.ts";
import { Page } from "./Shell.tsx";

/** 依出生年代推薦：10 到 30 歲時流行的歌 */
const YOUNG = "年輕時的歌";

export function SongsPage() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["songs"], queryFn: () => api<{ songs: Song[]; playlists: { id: string; name: string; songIds: string[] }[] }>("/elder/songs") });
  const songs = data?.songs ?? [];
  const rec = useQuery({ queryKey: ["recommendations", "songs"], queryFn: () => api<Recommendations>("/elder/recommendations") });
  const reasons = new Map(rec.data?.songs.map((r) => [r.id, r.reason]));
  const [filter, setFilter] = useState("全部");
  const [queue, setQueue] = useState<string[]>([]);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(0.7);
  const [progress, setProgress] = useState(0);
  const [note, setNote] = useState("");
  const [params, setParams] = useSearchParams();
  const player = useRef<MusicPlayer | null>(null);
  const v = voice.use();
  const current = songs.find((s) => s.id === queue[at]);

  const filters = useMemo(() => ["全部", ...(reasons.size ? [YOUNG] : []), "最愛", ...new Set(songs.map((s) => s.language)), ...(data?.playlists.map((p) => p.name) ?? [])], [data, reasons.size]);
  const list = filter === "全部" ? songs
    : filter === YOUNG ? (rec.data?.songs ?? []).flatMap((r) => songs.filter((s) => s.id === r.id))
    : filter === "最愛" ? songs.filter((s) => s.favorite) : songs.filter((s) => s.language === filter || data?.playlists.find((p) => p.name === filter)?.songIds.includes(s.id));

  const step = (d: number) => setAt((i) => (queue.length ? (i + d + queue.length) % queue.length : 0));
  const stepRef = useRef(step);
  stepRef.current = step;
  const playList = (ids: string[], i = 0) => { setQueue(ids); setAt(i); setPlaying(true); };

  useEffect(() => {
    if (!current) return;
    const p = createPlayer(current, () => stepRef.current(1));
    p.setVolume(volume);
    player.current = p;
    setProgress(0);
    void p.play().catch(() => setNote("這首歌現在放不出來，換一首聽聽。"));
    void api(`/elder/songs/${current.id}/played`, { method: "POST" }).catch(() => {});
    return () => p.stop();
  }, [current?.id, queue]);
  // 米莫說話、聆聽或跳出提醒時，音樂先停下來讓路
  const duck = v.speaking || v.listening;
  useEffect(() => {
    if (playing && !duck) void player.current?.play().catch(() => {});
    else player.current?.pause();
  }, [playing, duck, current?.id]);
  useEffect(() => player.current?.setVolume(volume), [volume]);
  useEffect(() => {
    const id = setInterval(() => setProgress(player.current?.progress() ?? 0), 500);
    return () => { clearInterval(id); stopPageVoice(); };
  }, []);

  const command = async (text: string) => {
    const c = parseSongCommand(text, songs);
    setNote(`您說：「${text}」`);
    if (c.type === "play") { await say(`好，來聽${c.reason}。`); playList(c.songIds); }
    else if (c.type === "next") step(1);
    else if (c.type === "prev") step(-1);
    else if (c.type === "pause") setPlaying(false);
    else if (c.type === "resume") current ? setPlaying(true) : playList(songs.map((s) => s.id));
    else if (c.type === "louder") setVolume((x) => Math.min(1, x + 0.2));
    else if (c.type === "softer") setVolume((x) => Math.max(0.1, x - 0.2));
    else { setNote("我沒找到這首歌。可以說歌名、歌手，或說「台語歌」。"); void say("我沒找到這首歌。可以說歌名，或說台語歌。"); }
  };
  const hear = async () => {
    if (overlayActive()) await voiceFree();
    await say("您想聽什麼歌？");
    const t = await listen();
    if (t) await command(t);
    else setNote("我沒聽到，再按一次試試。");
  };
  useEffect(() => {
    const q = params.get("ask");
    if (!q || !data) return;
    setParams({}, { replace: true });
    void command(q);
  }, [params, data]);
  const favorite = async (s: Song) => {
    await api(`/elder/songs/${s.id}/favorite`, { body: { favorite: !s.favorite } }).catch(() => {});
    void qc.invalidateQueries({ queryKey: ["songs"] });
  };
  return (
    <Page title="聽聽老歌" className="songs" side={<button className="btn btn-yes btn-lg" onClick={() => void hear()}><Mic aria-hidden />用說的點歌</button>}>
      <div className="song-list">
        <div className="chips" role="group" aria-label="分類">{filters.map((f) => <button key={f} className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>{f}</button>)}</div>
        <ul>{list.map((s, i) => <li key={s.id} className={s.id === current?.id ? "on" : ""}><button onClick={() => playList(list.map((x) => x.id), i)}><b>{s.title}</b><span>{filter === YOUNG && reasons.get(s.id) ? reasons.get(s.id) : `${s.artist}　${s.decade} 年代`}</span></button></li>)}
          {data && list.length === 0 && <li className="empty">這裡還沒有歌。聽到喜歡的，按愛心就會放進來。</li>}</ul>
      </div>
      <div className="now-playing">
        <div className={`record ${playing && !duck ? "spin" : ""}`} aria-hidden><i /></div>
        <p className="now-title" aria-live="polite">{current?.title ?? "選一首歌來聽"}</p>
        <p className="now-artist">{current ? current.artist : "按左邊的歌名，或用說的"}</p>
        {current && !current.fileId && <p className="small"><span className="tag">模擬音源</span>這是示範音樂，不是原曲</p>}
        <div className="track" aria-hidden><i style={{ width: `${progress * 100}%` }} /></div>
        <div className="controls">
          <button className="btn btn-round" aria-label="上一首" disabled={!current} onClick={() => step(-1)}><SkipBack /></button>
          <button className="btn btn-round btn-play btn-yes" aria-label={playing ? "暫停" : "播放"} onClick={() => (current ? setPlaying(!playing) : playList(list.map((s) => s.id)))}>{playing ? <Pause /> : <Play />}</button>
          <button className="btn btn-round" aria-label="下一首" disabled={!current} onClick={() => step(1)}><SkipForward /></button>
        </div>
        <div className="controls">
          <button className="btn btn-lg btn-plain" onClick={() => setVolume((x) => Math.max(0.1, x - 0.2))}><Volume1 aria-hidden />小聲</button>
          <button className="btn btn-lg btn-plain" onClick={() => setVolume((x) => Math.min(1, x + 0.2))}><Volume2 aria-hidden />大聲</button>
          <button className="btn btn-lg btn-plain" disabled={!current} aria-pressed={current?.favorite ?? false} onClick={() => current && void favorite(current)}><Heart aria-hidden fill={current?.favorite ? "currentColor" : "none"} />最愛</button>
        </div>
        <p className="note" role="status">{note}</p>
      </div>
    </Page>
  );
}
