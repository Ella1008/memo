import type { LatLng } from "@memo/shared";
import { useEffect, useMemo, useRef, useState } from "react";

export interface Marker extends LatLng {
  kind: "dest" | "me" | "home" | "step";
  label?: string;
}
interface Props {
  browserKey: string | null;
  markers: Marker[];
  path?: LatLng[];
  /** 導航時讓「我」保持在畫面中 */
  follow?: LatLng | null;
  onPick?: (p: LatLng) => void;
  label: string;
}

export function MapView(props: Props) {
  const [failed, setFailed] = useState(false);
  if (!props.browserKey) return <SchematicMap {...props} note="示意地圖（模擬）" />;
  if (failed) return <SchematicMap {...props} note="地圖載入失敗，先看示意圖" />;
  return <GoogleMap {...props} onFail={() => setFailed(true)} />;
}

/* ---------- Google Maps JavaScript API ---------- */
let loading: Promise<void> | null = null;
function loadGoogle(key: string): Promise<void> {
  loading ??= new Promise((resolve, reject) => {
    const w = window as unknown as Record<string, unknown>;
    w.__memoMapsReady = () => resolve();
    // 金鑰錯誤或網域不在允許清單時，Google 會呼叫這個函式
    w.gm_authFailure = () => { loading = null; window.dispatchEvent(new Event("memo:maps-auth")); reject(new Error("地圖金鑰無效")); };
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?${new URLSearchParams({ key, v: "weekly", loading: "async", language: "zh-TW", region: "TW", callback: "__memoMapsReady" })}`;
    s.onerror = () => { loading = null; reject(new Error("地圖載入失敗")); };
    document.head.append(s);
  });
  return loading;
}
/** 只留下道路，拿掉店家與大眾運輸圖示，減少干擾 */
const QUIET: google.maps.MapTypeStyle[] = [
  { featureType: "poi", stylers: [{ visibility: "off" }] },
  { featureType: "transit", elementType: "labels.icon", stylers: [{ visibility: "off" }] },
  { featureType: "road", elementType: "labels.text", stylers: [{ visibility: "simplified" }] },
];
const COLOR: Record<Marker["kind"], string> = { dest: "#b3261e", me: "#1a56b0", home: "#0f5b4d", step: "#8a4b08" };

function GoogleMap({ browserKey, markers, path = [], follow, onPick, label, onFail }: Props & { onFail: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<google.maps.Map | null>(null);
  const [ready, setReady] = useState(false);
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    let alive = true;
    const fail = () => alive && onFail();
    window.addEventListener("memo:maps-auth", fail);
    loadGoogle(browserKey!).then(() => {
      if (!alive || !box.current) return;
      map.current = new google.maps.Map(box.current, { center: { lat: 23.0, lng: 120.2 }, zoom: 16, disableDefaultUI: true, zoomControl: true, clickableIcons: false, styles: QUIET, gestureHandling: "greedy" });
      map.current.addListener("click", (e: google.maps.MapMouseEvent) => e.latLng && pick.current?.(e.latLng.toJSON()));
      setReady(true);
    }, fail);
    return () => { alive = false; window.removeEventListener("memo:maps-auth", fail); };
  }, [browserKey]);

  const fitKey = JSON.stringify([path[0], path.at(-1), markers.filter((m) => m.kind !== "me").map((m) => [m.lat, m.lng])]);
  useEffect(() => {
    if (!ready || !map.current) return;
    const pts = [...path, ...markers.filter((m) => m.kind !== "me")];
    if (pts.length === 1) { map.current.setCenter(pts[0]!); map.current.setZoom(17); return; }
    const b = new google.maps.LatLngBounds();
    for (const p of pts) b.extend(p);
    if (pts.length) map.current.fitBounds(b, 48);
  }, [ready, fitKey]);

  useEffect(() => {
    if (!ready || !map.current) return;
    const line = new google.maps.Polyline({ map: map.current, path, strokeColor: "#1a56b0", strokeWeight: 9, strokeOpacity: 0.85 });
    const pins = markers.map((m) => new google.maps.Marker({
      map: map.current, position: m, title: m.label ?? "",
      label: m.label ? { text: m.label, color: "#12302a", fontSize: "18px", fontWeight: "700", className: "gm-tag" } : undefined,
      icon: { path: google.maps.SymbolPath.CIRCLE, scale: m.kind === "step" ? 8 : 13, fillColor: COLOR[m.kind], fillOpacity: 1, strokeColor: "#fff", strokeWeight: 4, labelOrigin: new google.maps.Point(0, -2.4) },
    }));
    return () => { line.setMap(null); for (const p of pins) p.setMap(null); };
  }, [ready, JSON.stringify(markers), path]);

  useEffect(() => { if (ready && follow) map.current?.panTo(follow); }, [ready, follow?.lat, follow?.lng]);
  return <div className="map" ref={box} role="application" aria-label={label} />;
}

/* ---------- 示意地圖：沒有 Google 金鑰時使用 ---------- */
function SchematicMap({ markers, path = [], onPick, label, note }: Props & { note: string }) {
  const W = 800, H = 600;
  const still = markers.filter((m) => m.kind !== "me");
  const key = JSON.stringify([path, still.map((m) => [m.lat, m.lng])]);
  const view = useMemo(() => {
    const pts = [...path, ...still];
    const lats = pts.map((p) => p.lat), lngs = pts.map((p) => p.lng);
    const cLat = pts.length ? (Math.min(...lats) + Math.max(...lats)) / 2 : 23.0015;
    const cLng = pts.length ? (Math.min(...lngs) + Math.max(...lngs)) / 2 : 120.2105;
    const cos = Math.cos((cLat * Math.PI) / 180);
    const span = Math.max(0.0035, (Math.max(...lats, cLat) - Math.min(...lats, cLat)) * 1.5, ((Math.max(...lngs, cLng) - Math.min(...lngs, cLng)) * cos * 1.5 * H) / W);
    return { cLat, cLng, cos, s: H / span };
  }, [key]);
  const xy = (p: LatLng) => ({ x: W / 2 + (p.lng - view.cLng) * view.cos * view.s, y: H / 2 - (p.lat - view.cLat) * view.s });
  const line = path.map(xy).map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  return (
    <div className="map">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" role="img" aria-label={label} style={onPick ? { cursor: "crosshair" } : undefined}
        onClick={(e) => {
          if (!onPick) return;
          const m = e.currentTarget.getScreenCTM();
          if (!m) return;
          const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
          onPick({ lat: view.cLat - (p.y - H / 2) / view.s, lng: view.cLng + (p.x - W / 2) / (view.s * view.cos) });
        }}>
        <rect width={W} height={H} fill="#e3e9e2" />
        {[0, 1, 2, 3].flatMap((r) => [0, 1, 2, 3, 4].map((c) => <rect key={`${r}${c}`} x={c * 172 - 20} y={r * 156 - 4} width={148} height={132} rx={10} fill={(r * 5 + c) % 7 === 2 ? "#c9dfc6" : "#f3f5f0"} />))}
        {line && <><polyline points={line} fill="none" stroke="#fff" strokeWidth={22} strokeLinejoin="round" strokeLinecap="round" /><polyline points={line} fill="none" stroke="#1a56b0" strokeWidth={12} strokeLinejoin="round" strokeLinecap="round" /></>}
        {markers.map((m, i) => {
          const { x, y } = xy(m);
          const wide = (m.label?.length ?? 0) * 28 + 28;
          const lx = Math.max(6, Math.min(W - wide - 6, x - wide / 2));
          const ly = y > 90 ? y - 74 : y + 30;
          return (
            <g key={i} data-marker={m.kind}>
              {m.kind === "me" && <circle cx={x} cy={y} r={34} fill="#1a56b0" opacity={0.2} />}
              <circle cx={x} cy={y} r={m.kind === "step" ? 10 : 17} fill={COLOR[m.kind]} stroke="#fff" strokeWidth={5} />
              {m.label && <><rect x={lx} y={ly} width={wide} height={44} rx={10} fill="#fff" stroke={COLOR[m.kind]} strokeWidth={2.5} /><text x={lx + wide / 2} y={ly + 31} textAnchor="middle" fontSize={27} fontWeight={700} fill="#12302a">{m.label}</text></>}
            </g>
          );
        })}
      </svg>
      <span className="map-note">{note}</span>
    </div>
  );
}
