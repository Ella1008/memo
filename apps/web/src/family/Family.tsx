import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CalendarDays, ChartNoAxesColumn, ClipboardList, FileText, Footprints, House, Images, ListChecks, MapPin, TrendingUp, MenuIcon, NotebookPen, ShieldCheck, UserRound } from "lucide-react";
import { useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import { api, message } from "../lib/api.ts";
import { useConfig } from "../lib/config.ts";
import { connection, useLive } from "../lib/live.ts";
import { Field, Linked } from "./ui.tsx";

const NAV = [
  ["", "今天", House], ["elder", "長者資料", UserRound], ["care", "生活照護", ClipboardList], ["calendar", "行事曆", CalendarDays], ["activities", "活動紀錄", ListChecks], ["care-records", "回診照護紀錄", NotebookPen], ["places", "常去地點", MapPin], ["materials", "懷舊素材", Images],
  ["trips", "出門紀錄", Footprints], ["notifications", "通知與求助", Bell], ["reports", "每日報告", FileText], ["interactions", "互動報告", ChartNoAxesColumn], ["cognition", "認知趨勢", TrendingUp], ["privacy", "隱私與同意", ShieldCheck],
] as const;
export interface FamilyMe { user: { name: string; guardian: boolean }; elder: { name: string; nickname: string }; isDemo: boolean }
export const useFamilyMe = () => useQuery({ queryKey: ["family-me", "elder"], queryFn: () => api<FamilyMe>("/family/me") });

export function FamilyShell() {
  const qc = useQueryClient();
  const me = useFamilyMe();
  const net = connection.use();
  const [open, setOpen] = useState(false);
  const [alerts, setAlerts] = useState<{ id: number; title: string; body: string }[]>([]);
  const { pathname } = useLocation();
  useLive("family", true, (e) => {
    if (e.type === "alert") setAlerts((a) => [...a.slice(-2), { id: Date.now() + Math.random(), title: e.title, body: e.body }]);
  });
  const logout = async () => {
    await api("/auth/family/logout", { method: "POST" }).catch(() => {});
    qc.clear();
    location.assign("/family");
  };
  return (
    <div className="admin">
      <aside className={open ? "open" : ""}>
        <div className="brand"><img src="/icon.svg" alt="" width={36} height={36} /><div><b>米莫家屬後台</b><span>{me.data?.elder.name}（{me.data?.elder.nickname}）</span></div>
          <button className="icon-btn menu" aria-label="選單" aria-expanded={open} onClick={() => setOpen(!open)}><MenuIcon /></button></div>
        <nav>{NAV.map(([to, label, Icon]) => <NavLink key={to} to={`/family${to && `/${to}`}`} end={!to} onClick={() => setOpen(false)}><Icon aria-hidden size={19} />{label}</NavLink>)}</nav>
        <footer><span>{me.data?.user.name}</span><button className="link" onClick={() => void logout()}>登出</button></footer>
      </aside>
      <main key={pathname}>{!net.online && <p className="offline" role="status">連線中斷，畫面可能不是最新的。正在重新連線…</p>}<Outlet /></main>
      <div className="alerts" role="alert">{alerts.map((a) => <div key={a.id}><b>{a.title}</b><p><Linked text={a.body} /></p><button className="link" onClick={() => setAlerts((x) => x.filter((y) => y.id !== a.id))}>知道了</button></div>)}</div>
    </div>
  );
}

export function FamilyLogin() {
  const { data: config } = useConfig();
  const qc = useQueryClient();
  const [email, setEmail] = useState(config?.demo?.email ?? "");
  const [password, setPassword] = useState(config?.demo?.password ?? "");
  const [error, setError] = useState("");
  return (
    <form className="family-login" onSubmit={async (e) => {
      e.preventDefault();
      setError("");
      try {
        await api("/auth/family", { body: { email, password } });
        await qc.invalidateQueries({ queryKey: ["config"] });
      } catch (err) { setError(message(err)); }
    }}>
      <img src="/icon.svg" alt="" width={64} height={64} /><h1>米莫家屬後台</h1>
      <Field label="Email"><input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Field label="密碼"><input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary">登入</button>
      {config?.demo && <small>示範帳號已經填好，直接登入就可以。</small>}
      <a href="/elder">這台是米莫？到長者端</a>
    </form>
  );
}
