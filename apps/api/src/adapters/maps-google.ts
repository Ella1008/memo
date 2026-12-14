import { decodePolyline, type LatLng, type NavStep } from "@memo/shared";
import type { GeoPlace, MapsProvider, RouteRequest, RouteResult, Suggestion } from "./maps.ts";

const PLACES = "https://places.googleapis.com/v1";
const ROUTES = "https://routes.googleapis.com/directions/v2:computeRoutes";
const GEOCODE = "https://maps.googleapis.com/maps/api/geocode/json";

interface GStep {
  distanceMeters?: number;
  travelMode?: string;
  endLocation?: { latLng?: { latitude: number; longitude: number } };
  navigationInstruction?: { maneuver?: string; instructions?: string };
  transitDetails?: {
    stopDetails?: { departureStop?: { name?: string }; arrivalStop?: { name?: string } };
    headsign?: string;
    stopCount?: number;
    transitLine?: { name?: string; nameShort?: string };
  };
}
interface GPlace {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
  location: { latitude: number; longitude: number };
}

/** 長者聽不懂「向北走」，改成轉彎與距離 */
export function elderStepText(s: GStep): string {
  const t = s.transitDetails;
  if (t) {
    const line = t.transitLine?.nameShort || t.transitLine?.name || "車";
    const stops = t.stopCount ? `，坐 ${t.stopCount} 站` : "";
    return `在「${t.stopDetails?.departureStop?.name ?? "站牌"}」搭 ${line}${t.headsign ? `（往${t.headsign}）` : ""}${stops}，到「${t.stopDetails?.arrivalStop?.name ?? "目的地"}」下車`;
  }
  const raw = (s.navigationInstruction?.instructions ?? "").split("\n")[0]!.trim();
  const road = raw.match(/(?:走|進入|沿|上|接)\s*([^\s，,。]*?(?:路|街|巷|弄|大道)(?:[一二三四五六七八九十]段)?)/)?.[1];
  const turn: Record<string, string> = {
    TURN_LEFT: "左轉", TURN_SLIGHT_LEFT: "靠左走", TURN_SHARP_LEFT: "左轉", TURN_RIGHT: "右轉",
    TURN_SLIGHT_RIGHT: "靠右走", TURN_SHARP_RIGHT: "右轉", STRAIGHT: "直走", DEPART: "直走", UTURN_LEFT: "回頭走", UTURN_RIGHT: "回頭走",
  };
  const action = turn[s.navigationInstruction?.maneuver ?? ""];
  const far = s.distanceMeters ? `，大約走 ${Math.max(10, Math.round(s.distanceMeters / 10) * 10)} 公尺` : "";
  if (action) return `${action}${road ? `，走${road}` : ""}${far}`;
  const cleaned = raw.replace(/(向|往|朝)(正)?(東北|東南|西北|西南|東|西|南|北)(方)?(走|行走|前進|行)?/g, "直走");
  return `${cleaned || "往前走"}${far}`;
}

export class GoogleMaps implements MapsProvider {
  readonly simulated = false;
  constructor(private key: string) {}

  async #json<T>(url: string, init: RequestInit & { mask?: string } = {}): Promise<T> {
    const { mask, ...rest } = init;
    const r = await fetch(url, {
      ...rest,
      signal: AbortSignal.timeout(8000),
      headers: { "content-type": "application/json", "x-goog-api-key": this.key, ...(mask ? { "x-goog-fieldmask": mask } : {}) },
    });
    if (!r.ok) {
      const body = (await r.json().catch(() => null)) as { error?: { status?: string } } | null;
      throw new Error(`Google 地圖 HTTP ${r.status} ${body?.error?.status ?? ""}`.trim());
    }
    return (await r.json()) as T;
  }
  #bias(near: LatLng | null) {
    return near ? { locationBias: { circle: { center: { latitude: near.lat, longitude: near.lng }, radius: 20_000 } } } : {};
  }
  #place(p: GPlace): GeoPlace {
    return { placeId: p.id, name: p.displayName?.text ?? "", address: p.formattedAddress ?? "", lat: p.location.latitude, lng: p.location.longitude };
  }

  async autocomplete(input: string, sessionToken: string, near: LatLng | null): Promise<Suggestion[]> {
    const r = await this.#json<{ suggestions?: { placePrediction?: { placeId: string; text: { text: string }; structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } } } }[] }>(
      `${PLACES}/places:autocomplete`,
      { method: "POST", body: JSON.stringify({ input, sessionToken, languageCode: "zh-TW", includedRegionCodes: ["tw"], ...this.#bias(near) }) },
    );
    return (r.suggestions ?? []).flatMap((s) =>
      s.placePrediction
        ? [{ placeId: s.placePrediction.placeId, main: s.placePrediction.structuredFormat?.mainText?.text ?? s.placePrediction.text.text, secondary: s.placePrediction.structuredFormat?.secondaryText?.text ?? "" }]
        : [],
    );
  }
  async details(placeId: string, session: string) {
    const q = new URLSearchParams({ languageCode: "zh-TW", regionCode: "TW", sessionToken: session });
    return this.#place(await this.#json<GPlace>(`${PLACES}/places/${encodeURIComponent(placeId)}?${q}`, { mask: "id,displayName,formattedAddress,location" }));
  }
  async geocode(address: string) {
    const q = new URLSearchParams({ address, language: "zh-TW", region: "tw", components: "country:TW", key: this.key });
    const r = await this.#json<{ status: string; results: { place_id: string; formatted_address: string; geometry: { location: LatLng } }[] }>(`${GEOCODE}?${q}`);
    if (r.status === "ZERO_RESULTS") return null;
    if (r.status !== "OK") throw new Error(`Google Geocoding ${r.status}`);
    const g = r.results[0]!;
    return { placeId: g.place_id, name: address, address: g.formatted_address, ...g.geometry.location };
  }
  async searchText(textQuery: string, near: LatLng | null) {
    const r = await this.#json<{ places?: GPlace[] }>(`${PLACES}/places:searchText`, {
      method: "POST",
      mask: "places.id,places.displayName,places.formattedAddress,places.location",
      body: JSON.stringify({ textQuery, languageCode: "zh-TW", regionCode: "TW", pageSize: 3, ...this.#bias(near) }),
    });
    return (r.places ?? []).map((p) => this.#place(p));
  }
  async route({ from, to, mode, arriveBy }: RouteRequest): Promise<RouteResult | null> {
    const point = (p: LatLng) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });
    const r = await this.#json<{ routes?: { duration: string; distanceMeters?: number; warnings?: string[]; polyline: { encodedPolyline: string }; legs: { steps?: GStep[] }[] }[] }>(ROUTES, {
      method: "POST",
      mask: [
        "routes.duration", "routes.distanceMeters", "routes.warnings", "routes.polyline.encodedPolyline",
        "routes.legs.steps.distanceMeters", "routes.legs.steps.travelMode", "routes.legs.steps.endLocation",
        "routes.legs.steps.navigationInstruction", "routes.legs.steps.transitDetails",
      ].join(","),
      body: JSON.stringify({
        origin: point(from), destination: point(to), languageCode: "zh-TW", regionCode: "TW", units: "METRIC",
        travelMode: mode === "walk" ? "WALK" : mode === "transit" ? "TRANSIT" : "DRIVE",
        ...(mode === "transit" && arriveBy ? { arrivalTime: arriveBy.toISOString() } : {}),
      }),
    });
    const best = r.routes?.[0];
    if (!best) return null;
    const steps: NavStep[] = best.legs.flatMap((l) => l.steps ?? []).map((s) => ({
      text: elderStepText(s),
      source: "map",
      end: s.endLocation?.latLng ? { lat: s.endLocation.latLng.latitude, lng: s.endLocation.latLng.longitude } : null,
      meters: s.distanceMeters ?? null,
    }));
    return {
      minutes: Number.parseFloat(best.duration) / 60,
      meters: best.distanceMeters ?? 0,
      steps,
      path: decodePolyline(best.polyline.encodedPolyline),
      warnings: best.warnings ?? [],
    };
  }
}
