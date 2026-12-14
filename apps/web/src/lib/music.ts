/**
 * 音源介面。接上有授權的音樂服務時，實作同一個介面即可。
 * Mock 會用合成音色彈一段隨機的五聲音階，不是原曲；家屬上傳音檔後就播放真正的檔案。
 */
export interface MusicPlayer {
  readonly simulated: boolean;
  play(): Promise<void>;
  pause(): void;
  stop(): void;
  setVolume(v: number): void;
  /** 0–1 */
  progress(): number;
}

class FilePlayer implements MusicPlayer {
  readonly simulated = false;
  #a: HTMLAudioElement;
  constructor(url: string, onEnd: () => void) {
    this.#a = new Audio(url);
    this.#a.onended = onEnd;
  }
  play() { return this.#a.play(); }
  pause() { this.#a.pause(); }
  stop() { this.#a.pause(); this.#a.removeAttribute("src"); this.#a.load(); }
  setVolume(v: number) { this.#a.volume = v; }
  progress() { return this.#a.duration ? this.#a.currentTime / this.#a.duration : 0; }
}

const SCALE = [0, 2, 4, 7, 9, 12, 14];
const LENGTH = 48;
const BEAT = 0.55;
class SynthPlayer implements MusicPlayer {
  readonly simulated = true;
  #ctx = new AudioContext();
  #gain = this.#ctx.createGain();
  #notes: number[];
  #i = 0;
  #next = 0;
  #timer: ReturnType<typeof setInterval> | null = null;
  constructor(seed: string, private onEnd: () => void) {
    this.#gain.connect(this.#ctx.destination);
    let h = 2166136261;
    for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    let at = 3;
    this.#notes = Array.from({ length: LENGTH }, () => {
      h = Math.imul(h ^ (h >>> 15), 2246822507);
      at = Math.max(0, Math.min(SCALE.length - 1, at + ((h >>> 3) % 5) - 2));
      return SCALE[at]!;
    });
  }
  async play() {
    await this.#ctx.resume();
    this.#next = this.#ctx.currentTime + 0.05;
    this.#timer ??= setInterval(() => {
      while (this.#next < this.#ctx.currentTime + 0.3) {
        if (this.#i >= LENGTH) { this.pause(); this.onEnd(); return; }
        this.#note(this.#notes[this.#i]!, this.#next, this.#i % 4 === 3 ? BEAT * 1.8 : BEAT);
        this.#next += this.#i % 4 === 3 ? BEAT * 2 : BEAT;
        this.#i++;
      }
    }, 100);
  }
  #note(semi: number, at: number, len: number) {
    for (const [type, mult, vol] of [["triangle", 1, 0.22], ["sine", 2, 0.06]] as const) {
      const o = this.#ctx.createOscillator();
      const g = this.#ctx.createGain();
      o.type = type;
      o.frequency.value = 261.6 * mult * 2 ** (semi / 12);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(vol, at + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, at + len);
      o.connect(g).connect(this.#gain);
      o.start(at);
      o.stop(at + len);
    }
  }
  pause() {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }
  stop() { this.pause(); void this.#ctx.close(); }
  setVolume(v: number) { this.#gain.gain.value = v; }
  progress() { return this.#i / LENGTH; }
}

export const createPlayer = (song: { id: string; fileId: string | null }, onEnd: () => void): MusicPlayer =>
  song.fileId ? new FilePlayer(`/api/files/${song.fileId}`, onEnd) : new SynthPlayer(song.id, onEnd);
