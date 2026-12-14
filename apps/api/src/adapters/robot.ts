import type { LatLng } from "@memo/shared";

export type DockState = "undocked" | "returning" | "charging" | "failed";

/** 機器人硬體介面。實際行走、對接、避障都屬於機器人本體，網頁端只發出請求與接收狀態。 */
export interface RobotAdapter {
  readonly simulated: boolean;
  getBattery(): Promise<number>;
  returnToDock(): Promise<void>;
  onDockState(fn: (s: DockState) => void): () => void;
  /** 由機器人本體走在前面帶路。尚未有硬體實作時必須回 accepted: false */
  leadTo(destination: LatLng): Promise<{ accepted: boolean; reason: string }>;
}

export class MockRobot implements RobotAdapter {
  readonly simulated = true;
  #listeners = new Set<(s: DockState) => void>();
  #last: number;
  #dockAt: number | null = null;

  constructor(private now: () => Date, public battery = 86, public state: DockState = "undocked") {
    this.#last = now().getTime();
    if (state === "returning") this.#dockAt = this.#last + 8000;
  }
  async getBattery() {
    this.#advance();
    return Math.round(this.battery);
  }
  async returnToDock() {
    this.#set("returning");
    this.#dockAt = this.now().getTime() + 8000;
  }
  onDockState(fn: (s: DockState) => void) {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  }
  async leadTo() {
    return { accepted: false, reason: "機器人本體的帶路功能還沒有接上（模擬）" };
  }
  /** 示範工具用 */
  setBattery(n: number) {
    this.#last = this.now().getTime();
    this.battery = n;
    if (n < 100 && this.state === "charging") this.#set("undocked");
  }
  #set(s: DockState) {
    this.state = s;
    for (const fn of this.#listeners) fn(s);
  }
  #advance() {
    const t = this.now().getTime();
    // 時間快轉時最多算一分鐘，避免示範跳一天就沒電
    const sec = Math.min(60, Math.max(0, (t - this.#last) / 1000));
    this.#last = t;
    if (this.state === "returning" && this.#dockAt !== null && t >= this.#dockAt) {
      this.#dockAt = null;
      this.#set("charging");
    } else if (this.state === "charging") {
      this.battery = Math.min(100, this.battery + sec); // 模擬：每秒 1%
      if (this.battery >= 100) this.#set("undocked");
    } else {
      this.battery = Math.max(1, this.battery - sec / 300); // 模擬：每 5 分鐘 1%
    }
  }
}
