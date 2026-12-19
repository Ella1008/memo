import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode, Suspense, useLayoutEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Navigate, RouterProvider, useLocation } from "react-router";
import { AlbumPage } from "./elder/Album.tsx";
import { ChatPage } from "./elder/Chat.tsx";
import { CalendarPage } from "./elder/Calendar.tsx";
import { FamilyPage, MoodPage, RemindersPage, SettingsPage } from "./elder/Daily.tsx";
import { GamePage } from "./elder/Games.tsx";
import { GoPage } from "./elder/Go.tsx";
import { HelpPage } from "./elder/Help.tsx";
import { ElderHome } from "./elder/Home.tsx";
import { ElderLogin } from "./elder/Login.tsx";
import { MemoryCategory, MemoryPage, TimeTunnel } from "./elder/Memory.tsx";
import { NavigatePage } from "./elder/Navigate.tsx";
import { PhotoPage } from "./elder/Photo.tsx";
import { ElderShell } from "./elder/Shell.tsx";
import { SongsPage } from "./elder/Songs.tsx";
import { TodaySummaryPage, TrendPage } from "./elder/Today.tsx";
import { ApiError } from "./lib/api.ts";
import { useConfig } from "./lib/config.ts";
import { unlock } from "./lib/unlock.ts";
import { DemoPanel } from "./ui/DemoPanel.tsx";
import "@fontsource/huninn/index.css";
import "@fontsource-variable/noto-sans-tc/index.css";
import "./styles/base.css";
import "./styles/elder.css";
import "./styles/family.css";

const client = new QueryClient({
  defaultOptions: { queries: { staleTime: 5000, networkMode: "always", retry: (n, e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && n < 2 }, mutations: { networkMode: "always" } },
});

function Gate({ kind, login, children }: { kind: "elder" | "family"; login: ReactNode; children: ReactNode }) {
  const { data, isError } = useConfig();
  const { unlocked } = unlock.use();
  // 長者端的字級由 html 決定，要在第一次繪製前就設好
  useLayoutEffect(() => {
    document.documentElement.dataset.surface = kind;
    document.title = kind === "elder" ? "米莫 Memo" : "米莫家屬後台";
  }, [kind]);
  if (isError) return <p className="boot">現在連不上米莫的主機，請檢查網路後重新整理。</p>;
  if (!data) return <p className="boot">米莫正在醒來…</p>;
  const open = data[kind] && (kind === "family" || !data.demo || unlocked);
  return <>{open ? children : login}{data.demo && kind === "elder" && <DemoPanel />}</>;
}
const Elder = () => <Gate kind="elder" login={<ElderLogin />}><ElderShell /></Gate>;

const FamilyApp = lazy(() => import("./family/routes.tsx"));
const Family = () => {
  useLocation();
  return <Suspense fallback={<p className="boot">載入中…</p>}><FamilyApp Gate={Gate} /></Suspense>;
};

const router = createBrowserRouter([
  { path: "/", element: <Navigate to="/elder" replace /> },
  {
    path: "/elder", element: <Elder />,
    children: [
      { index: true, element: <ElderHome /> }, { path: "chat", element: <ChatPage /> }, { path: "memory", element: <MemoryPage /> }, { path: "memory/tunnel", element: <TimeTunnel /> }, { path: "memory/:category", element: <MemoryCategory /> },
      { path: "songs", element: <SongsPage /> }, { path: "today", element: <TodaySummaryPage /> }, { path: "trend", element: <TrendPage /> }, { path: "reminders", element: <RemindersPage /> }, { path: "family", element: <FamilyPage /> }, { path: "mood", element: <MoodPage /> }, { path: "calendar", element: <CalendarPage /> }, { path: "games/:kind", element: <GamePage /> },
      { path: "photo", element: <PhotoPage /> }, { path: "album", element: <AlbumPage /> }, { path: "go", element: <GoPage /> }, { path: "nav/:id", element: <NavigatePage /> }, { path: "nav/plan/:planId", element: <NavigatePage /> }, { path: "help", element: <HelpPage /> }, { path: "settings", element: <SettingsPage /> },
    ],
  },
  { path: "/family/*", element: <Family /> },
  { path: "*", element: <Navigate to="/elder" replace /> },
]);

if (import.meta.env.PROD && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js");
createRoot(document.getElementById("root")!).render(<StrictMode><QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider></StrictMode>);
