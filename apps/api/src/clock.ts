/** 可以位移的時鐘。正式環境位移永遠是 0；示範與測試用它跑「明天早上七點」。 */
export class Clock {
  #offset = 0;
  now(): Date {
    return new Date(Date.now() + this.#offset);
  }
  jumpTo(at: Date) {
    this.#offset = at.getTime() - Date.now();
  }
  reset() {
    this.#offset = 0;
  }
  get shifted() {
    return Math.abs(this.#offset) > 1000;
  }
}
