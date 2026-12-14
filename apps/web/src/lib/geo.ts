import { distanceMeters, type Fix, type LatLng } from "@memo/shared";
import { createStore } from "./store.ts";

export type GeoStatus = "waiting" | "ok" | "denied" | "unavailable";
export interface GeoWatch {
  stop(): void;
}

/** 示範模式的「模擬走路」：沿著路線前進，可以故意走偏 */
export const simWalk = createStore({ speed: 9, offRoute: false, paused: false });

export const useSimulated = (mapsMock: boolean, demo: boolean) => demo && mapsMock && localStorage.getItem("memo.geo") !== "device";

export function watchDevice(onFix: (f: Fix) => void, onStatus: (s: GeoStatus) => void): GeoWatch {
  if (!navigator.geolocation) {
    onStatus("unavailable");
    return { stop() {} };
  }
  onStatus("waiting");
  const id = navigator.geolocation.watchPosition(
    (p) => {
      onStatus("ok");
      onFix({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy });
    },
    (e) => onStatus(e.code === e.PERMISSION_DENIED ? "denied" : "unavailable"),
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 20_000 },
  );
  return { stop: () => navigator.geolocation.clearWatch(id) };
}

export function watchSimulated(path: LatLng[], onFix: (f: Fix) => void, onStatus: (s: GeoStatus) => void): GeoWatch {
  onStatus("ok");
  let walked = 0;
  const id = setInterval(() => {
    const s = simWalk.get();
    if (path.length < 2) return;
    if (!s.paused && !s.offRoute) walked += s.speed;
    let left = walked;
    let at = path[path.length - 1]!;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!, b = path[i]!;
      const d = distanceMeters(a, b);
      if (left <= d) {
        const t = d === 0 ? 0 : left / d;
        at = { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
        break;
      }
      left -= d;
    }
    onFix(s.offRoute ? { lat: at.lat + 0.0009, lng: at.lng - 0.0009, accuracy: 8 } : { ...at, accuracy: 8 });
  }, 1000);
  return { stop: () => clearInterval(id) };
}

/** 只問一次目前位置；拿不到就回 null，由後端改用住家當起點 */
export function currentPosition(timeout = 6000): Promise<LatLng | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    const timer = setTimeout(() => resolve(null), timeout + 500);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        clearTimeout(timer);
        resolve({ lat: p.coords.latitude, lng: p.coords.longitude });
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
      { enableHighAccuracy: true, timeout, maximumAge: 10_000 },
    );
  });
}
