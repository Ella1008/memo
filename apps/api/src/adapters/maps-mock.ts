import { distanceMeters, type LatLng, type NavStep } from "@memo/shared";
import type { GeoPlace, MapsProvider, RouteRequest, RouteResult } from "./maps.ts";

/** 虛構地點。座標落在台南市區，只為了讓示範的距離合理 */
export const MOCK_PLACES: GeoPlace[] = [
  { placeId: "mock-home", name: "王奶奶的家", address: "台南市北區示範路 12 號（虛構）", lat: 23.0015, lng: 120.2105 },
  { placeId: "mock-hospital", name: "安心紀念醫院", address: "台南市北區健康示範路 1 號（虛構）", lat: 23.0052, lng: 120.2138 },
  { placeId: "mock-clinic", name: "康福診所", address: "台南市北區平安示範街 20 號（虛構）", lat: 22.9988, lng: 120.2079 },
  { placeId: "mock-community", name: "長青社區活動中心", address: "台南市北區長青示範街 8 號（虛構）", lat: 23.0003, lng: 120.2142 },
  { placeId: "mock-friend", name: "王阿姨家", address: "台南市北區好鄰示範巷 5 號（虛構）", lat: 23.0031, lng: 120.2085 },
  { placeId: "mock-noodle", name: "阿卿麵店", address: "台南市北區示範路 66 號（虛構）", lat: 22.9999, lng: 120.2118 },
  { placeId: "mock-market", name: "東門示範市場", address: "台南市東區市場示範路 3 號（虛構）", lat: 22.9965, lng: 120.2161 },
  { placeId: "mock-park", name: "大榕樹公園", address: "台南市北區榕樹示範路 2 號（虛構）", lat: 23.0041, lng: 120.2112 },
];

export class MockMaps implements MapsProvider {
  readonly simulated = true;
  /** 測試用：模擬地圖服務故障 */
  down = false;

  #check() {
    if (this.down) throw new Error("模擬：地圖服務無法連線");
  }
  async autocomplete(input: string) {
    this.#check();
    const q = input.trim();
    return MOCK_PLACES.filter((p) => p.name.includes(q) || p.address.includes(q)).map((p) => ({ placeId: p.placeId!, main: p.name, secondary: p.address }));
  }
  async details(placeId: string) {
    this.#check();
    const p = MOCK_PLACES.find((x) => x.placeId === placeId);
    if (!p) throw new Error("模擬：找不到地點");
    return p;
  }
  async geocode(address: string) {
    this.#check();
    const q = address.trim();
    return MOCK_PLACES.find((p) => p.address === q || p.name === q) ?? MOCK_PLACES.find((p) => p.address.includes(q)) ?? null;
  }
  async searchText(query: string) {
    this.#check();
    return MOCK_PLACES.filter((p) => p.name.includes(query) || query.includes(p.name)).slice(0, 3);
  }
  /** 先南北再東西的直角路線，步驟與距離由座標算出 */
  async route({ from, to, mode }: RouteRequest): Promise<RouteResult> {
    this.#check();
    const midLat = from.lat + (to.lat - from.lat) * 0.55;
    const pts: LatLng[] = [from, { lat: midLat, lng: from.lng }, { lat: midLat, lng: to.lng }, to];
    const north = to.lat >= from.lat, east = to.lng >= from.lng;
    const first = north === east ? "右轉" : "左轉";
    const second = north === east ? "左轉" : "右轉";
    const leg = (i: number) => Math.round(distanceMeters(pts[i - 1]!, pts[i]!) / 10) * 10;
    const texts =
      mode === "transit"
        ? [`走到站牌，大約走 ${leg(1)} 公尺`, "搭示範 1 路公車，坐 3 站下車", `下車後直走，大約走 ${leg(3)} 公尺`]
        : [`直走，大約走 ${leg(1)} 公尺`, `${first}，走到第二個路口，大約走 ${leg(2)} 公尺`, `${second}，再直走，大約走 ${leg(3)} 公尺`];
    const steps: NavStep[] = texts.map((text, i) => ({ text, source: "map", end: pts[i + 1]!, meters: leg(i + 1) }));
    const meters = leg(1) + leg(2) + leg(3);
    const minutes = mode === "walk" ? meters / 75 : mode === "transit" ? 8 + meters / 250 : 3 + meters / 400;
    return { minutes, meters, steps, path: pts, warnings: [] };
  }
}
