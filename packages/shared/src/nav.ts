/** 逐步帶路的核心：純函式，前端用它處理定位，測試可以直接餵座標。 */
export interface LatLng {
  lat: number;
  lng: number;
}
export interface Fix extends LatLng {
  /** 公尺 */
  accuracy: number;
}

export const ARRIVE_METERS = 30;
export const OFF_ROUTE_METERS = 50;
const STEP_REACHED_METERS = 20;
/** 誤差太大的定位不拿來判斷，避免在室內亂跳 */
const MAX_USABLE_ACCURACY = 60;
/** 連續幾次偏離才算，避免 GPS 飄一下就重新規劃 */
const OFF_ROUTE_FIXES = 2;

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

export function distanceMeters(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 點到折線的最短距離（小範圍內用平面近似） */
export function distanceToPath(p: LatLng, path: LatLng[]): number {
  if (path.length === 0) return Infinity;
  if (path.length === 1) return distanceMeters(p, path[0]!);
  const kx = rad(1) * R * Math.cos(rad(p.lat));
  const ky = rad(1) * R;
  let best = Infinity;
  for (let i = 1; i < path.length; i++) {
    const ax = (path[i - 1]!.lng - p.lng) * kx, ay = (path[i - 1]!.lat - p.lat) * ky;
    const bx = (path[i]!.lng - p.lng) * kx, by = (path[i]!.lat - p.lat) * ky;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

/** Google encoded polyline */
export function decodePolyline(encoded: string): LatLng[] {
  const out: LatLng[] = [];
  let i = 0, lat = 0, lng = 0;
  const next = () => {
    let shift = 0, result = 0, b: number;
    do {
      b = encoded.charCodeAt(i++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && i < encoded.length);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (i < encoded.length) {
    lat += next();
    lng += next();
    out.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return out;
}

export interface NavStep {
  text: string;
  /** family：家屬寫的走法；map：地圖路線 */
  source: "family" | "map";
  /** 這一步做完時應該在的位置；沒有座標的步驟只能由長者說「好了」前進 */
  end: LatLng | null;
  meters?: number | null;
}

export interface NavState {
  step: number;
  offRouteFixes: number;
  arrived: boolean;
}
export type NavSignal = "advance" | "off_route" | "arrived" | null;

export const initialNav: NavState = { step: 0, offRouteFixes: 0, arrived: false };

export interface NavRoute {
  steps: NavStep[];
  path: LatLng[];
  destination: LatLng | null;
}

export function onFix(state: NavState, route: NavRoute, fix: Fix): { state: NavState; signal: NavSignal } {
  if (state.arrived || fix.accuracy > MAX_USABLE_ACCURACY) return { state, signal: null };

  if (route.destination && distanceMeters(fix, route.destination) <= ARRIVE_METERS) {
    return { state: { ...state, arrived: true, offRouteFixes: 0 }, signal: "arrived" };
  }

  if (route.path.length > 1 && distanceToPath(fix, route.path) > OFF_ROUTE_METERS) {
    const n = state.offRouteFixes + 1;
    if (n >= OFF_ROUTE_FIXES) return { state: { ...state, offRouteFixes: 0 }, signal: "off_route" };
    return { state: { ...state, offRouteFixes: n }, signal: null };
  }

  const current = route.steps[state.step];
  const isLast = state.step >= route.steps.length - 1;
  if (!isLast && current?.end && distanceMeters(fix, current.end) <= STEP_REACHED_METERS) {
    return { state: { ...state, step: state.step + 1, offRouteFixes: 0 }, signal: "advance" };
  }
  return { state: state.offRouteFixes ? { ...state, offRouteFixes: 0 } : state, signal: null };
}

/** 地點的 Google 地圖連結：家屬貼的優先，沒有就用座標或「名稱 地址」查 */
export function placeMapUrl(p: { mapUrl: string; name: string; address: string; lat: number | null; lng: number | null; mode: "walk" | "transit" | "family" }): string {
  if (p.mapUrl) return p.mapUrl;
  return googleMapsAppUrl(p.lat !== null && p.lng !== null ? { lat: p.lat, lng: p.lng } : null, [p.name, p.address].filter(Boolean).join(" "), p.mode);
}

export function googleMapsAppUrl(dest: LatLng | null, address: string, mode: "walk" | "transit" | "family"): string {
  const params = new URLSearchParams({
    api: "1",
    destination: dest ? `${dest.lat},${dest.lng}` : address,
    travelmode: mode === "walk" ? "walking" : mode === "transit" ? "transit" : "driving",
  });
  return `https://www.google.com/maps/dir/?${params}`;
}
