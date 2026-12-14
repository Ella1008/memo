import type { LatLng, NavStep, TravelMode } from "@memo/shared";

export interface GeoPlace extends LatLng {
  placeId: string | null;
  name: string;
  address: string;
}
export interface Suggestion {
  placeId: string;
  main: string;
  secondary: string;
}
export interface RouteRequest {
  from: LatLng;
  to: LatLng;
  mode: TravelMode;
  /** 大眾運輸用：希望幾點前到 */
  arriveBy: Date | null;
}
export interface RouteResult {
  minutes: number;
  meters: number;
  steps: NavStep[];
  path: LatLng[];
  warnings: string[];
}
export interface MapsProvider {
  readonly simulated: boolean;
  autocomplete(input: string, session: string, near: LatLng | null): Promise<Suggestion[]>;
  details(placeId: string, session: string): Promise<GeoPlace>;
  geocode(address: string): Promise<GeoPlace | null>;
  searchText(query: string, near: LatLng | null): Promise<GeoPlace[]>;
  route(r: RouteRequest): Promise<RouteResult | null>;
}
