import type { ServerEvent } from "@memo/shared";

export type Audience = "elder" | "family";
type Listener = (e: ServerEvent) => void;

/** 單一程序內的即時推送。要開多個 API 執行個體時，換成 Postgres LISTEN/NOTIFY 或 Redis。 */
export class Bus {
  #subs = new Map<string, Set<Listener>>();

  subscribe(elderId: string, audience: Audience, fn: Listener): () => void {
    const key = `${elderId}:${audience}`;
    const set = this.#subs.get(key) ?? new Set();
    this.#subs.set(key, set.add(fn));
    return () => set.delete(fn);
  }
  publish(elderId: string, audience: Audience | "both", event: ServerEvent) {
    for (const a of audience === "both" ? (["elder", "family"] as const) : [audience]) {
      for (const fn of this.#subs.get(`${elderId}:${a}`) ?? []) fn(event);
    }
  }
  /** 告訴兩端哪些資料變了，前端據此重新抓取 */
  changed(elderId: string, ...topics: string[]) {
    this.publish(elderId, "both", { type: "changed", topics });
  }
  broadcast(event: ServerEvent) {
    for (const set of this.#subs.values()) for (const fn of set) fn(event);
  }
}
