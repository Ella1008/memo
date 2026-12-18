import type { FastifyBaseLogger } from "fastify";
import { ClaudeAi } from "../adapters/ai-claude.ts";
import { GeminiAi } from "../adapters/ai-gemini.ts";
import { MockAi } from "../adapters/ai-mock.ts";
import type { AiProvider } from "../adapters/ai.ts";
import { WhisperAsr, type Asr } from "../adapters/asr.ts";
import { GoogleMaps } from "../adapters/maps-google.ts";
import { MockMaps } from "../adapters/maps-mock.ts";
import type { MapsProvider } from "../adapters/maps.ts";
import { createNotify, type NotifyAdapters } from "../adapters/notify.ts";
import type { RobotAdapter } from "../adapters/robot.ts";
import { createStorage, type Storage } from "../adapters/storage.ts";
import { Bus } from "../bus.ts";
import { Clock } from "../clock.ts";
import type { Db } from "../db/client.ts";
import type { Env } from "../env.ts";

/** 所有服務共用的依賴。測試時可以逐一替換。 */
export interface Ctx {
  env: Env;
  db: Db;
  clock: Clock;
  bus: Bus;
  ai: AiProvider;
  /** 主要 AI 失敗時的規則版備援 */
  aiFallback: AiProvider;
  /** null 代表用瀏覽器內建辨識，後端不經手錄音 */
  asr: Asr | null;
  mapsProvider: MapsProvider;
  notify: NotifyAdapters;
  storage: Storage;
  robots: Map<string, RobotAdapter>;
  log: Pick<FastifyBaseLogger, "info" | "warn" | "error">;
}

export function createCtx(env: Env, db: Db, log: Ctx["log"]): Ctx {
  return {
    env, db, log,
    clock: new Clock(),
    bus: new Bus(),
    ai: createAi(env, log),
    aiFallback: new MockAi(),
    asr: env.ASR_PROVIDER === "whisper" ? new WhisperAsr(env.OPENAI_API_KEY!, env.WHISPER_MODEL, env.WHISPER_BASE_URL) : null,
    mapsProvider: env.MAPS_PROVIDER === "google" ? new GoogleMaps(env.GOOGLE_MAPS_SERVER_KEY!) : new MockMaps(),
    notify: createNotify(env),
    storage: createStorage(env),
    robots: new Map(),
  };
}

function createAi(env: Env, log: Ctx["log"]): AiProvider {
  if (env.AI_PROVIDER === "claude") return new ClaudeAi(env.ANTHROPIC_MODEL);
  if (env.AI_PROVIDER === "gemini") {
    return new GeminiAi(env.GEMINI_API_KEY!, {
      models: [env.GEMINI_MODEL, env.GEMINI_FALLBACK_MODEL.trim()].filter(Boolean),
      onFallback: (info) => log.warn(info, "Gemini 主要模型失敗，改用備援模型"),
    });
  }
  return new MockAi();
}

/** AI 失敗時退回規則版，長者端永遠有回應；degraded 讓畫面與紀錄能如實標示 */
export async function withAi<T>(ctx: Ctx, fn: (ai: AiProvider) => Promise<T>): Promise<{ value: T; provider: AiProvider["name"]; degraded: boolean }> {
  try {
    return { value: await fn(ctx.ai), provider: ctx.ai.name, degraded: false };
  } catch (err) {
    ctx.log.warn({ err: err instanceof Error ? err.message : String(err) }, "AI 呼叫失敗，改用規則版");
    return { value: await fn(ctx.aiFallback), provider: "mock", degraded: true };
  }
}
