import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const root = fileURLToPath(new URL("../../../", import.meta.url));
if (existsSync(`${root}.env`) && process.env.NODE_ENV !== "test") process.loadEnvFile(`${root}.env`);

const flag = (fallback: boolean) =>
  z.enum(["true", "false", ""]).optional().transform((v) => (v ? v === "true" : fallback));
const opt = z.string().optional().transform((v) => v?.trim() || undefined);
const production = process.env.NODE_ENV === "production";

const Env = z
  .object({
    PORT: z.coerce.number().default(8787),
    HOST: z.string().default("127.0.0.1"),
    /** postgres://… 或留空使用內嵌 PGlite；"memory" 只用於測試 */
    DATABASE_URL: opt,
    DATA_DIR: z.string().default(`${root}apps/api/.data`),
    WEB_DIST: z.string().default(`${root}apps/web/dist`),
    MIGRATIONS_DIR: z.string().default(`${root}apps/api/drizzle`),
    /** 展示長者的回憶照片 */
    DEMO_PHOTOS_DIR: z.string().default(`${root}apps/api/demo-photos`),
    COOKIE_SECURE: flag(production),
    TRUST_PROXY: flag(false),
    /** 設了之後，登入憑證本身帶簽章，不必查資料庫也認得。Vercel 展示模式有多個分身、各有一份記憶體資料庫時使用 */
    SESSION_SECRET: opt,
    /** 推送連線最長秒數，0 代表不限。平台會強制切斷長連線時，提早自己換線 */
    STREAM_MAX_SECONDS: z.coerce.number().min(0).default(0),

    /** 示範工具：時間快轉、模擬電量、臉部登入示範。正式環境預設關閉 */
    DEMO_TOOLS: flag(!production),
    SEED_DEMO: flag(!production),

    AI_PROVIDER: z.enum(["mock", "claude", "gemini"]).default("mock"),
    ANTHROPIC_MODEL: z.string().default("claude-opus-5-5"),
    GEMINI_API_KEY: opt,
    GEMINI_MODEL: z.string().default("gemini-3.5-flash-lite"),
    /** 主要模型忙碌或超過額度時改用。設成空字串就不用備援模型 */
    GEMINI_FALLBACK_MODEL: z.string().default("gemini-3.1-flash-lite"),

    /** 語音轉文字：browser 用瀏覽器內建（只有國語），whisper 由後端送 OpenAI Whisper 或相容服務 */
    ASR_PROVIDER: z.enum(["browser", "whisper"]).default("browser"),
    OPENAI_API_KEY: opt,
    WHISPER_MODEL: z.string().default("whisper-1"),
    /** 自架相容服務（例如 faster-whisper-server）時改這裡 */
    WHISPER_BASE_URL: z.string().url().default("https://api.openai.com/v1"),

    MAPS_PROVIDER: z.enum(["mock", "google"]).default("mock"),
    GOOGLE_MAPS_SERVER_KEY: opt,
    GOOGLE_MAPS_BROWSER_KEY: opt,
    MAPS_DAILY_BUDGET_USD: z.coerce.number().positive().default(2),

    SMS_PROVIDER: z.enum(["mock", "twilio"]).default("mock"),
    TWILIO_ACCOUNT_SID: opt,
    TWILIO_AUTH_TOKEN: opt,
    TWILIO_FROM: opt,
    LINE_PROVIDER: z.enum(["mock", "line"]).default("mock"),
    LINE_CHANNEL_ACCESS_TOKEN: opt,
    EMAIL_PROVIDER: z.enum(["mock", "smtp"]).default("mock"),
    SMTP_URL: opt,
    EMAIL_FROM: opt,

    STORAGE_PROVIDER: z.enum(["local", "s3"]).default("local"),
    /** 32 bytes，base64。openssl rand -base64 32 */
    FILE_ENCRYPTION_KEY: opt,
    S3_ENDPOINT: opt,
    S3_BUCKET: opt,
    S3_REGION: z.string().default("auto"),
    S3_ACCESS_KEY_ID: opt,
    S3_SECRET_ACCESS_KEY: opt,
  })
  .superRefine((e, ctx) => {
    const need = (when: boolean, keys: (keyof typeof e)[]) => {
      if (when) for (const k of keys) if (!e[k]) ctx.addIssue({ code: "custom", path: [k], message: "必須設定" });
    };
    need(e.AI_PROVIDER === "gemini", ["GEMINI_API_KEY"]);
    need(e.ASR_PROVIDER === "whisper", ["OPENAI_API_KEY"]);
    need(e.MAPS_PROVIDER === "google", ["GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY"]);
    need(e.SMS_PROVIDER === "twilio", ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM"]);
    need(e.LINE_PROVIDER === "line", ["LINE_CHANNEL_ACCESS_TOKEN"]);
    need(e.EMAIL_PROVIDER === "smtp", ["SMTP_URL", "EMAIL_FROM"]);
    need(e.STORAGE_PROVIDER === "s3", ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"]);
    need(production, ["DATABASE_URL", "FILE_ENCRYPTION_KEY"]);
  });

export type Env = z.output<typeof Env>;

export function loadEnv(overrides: Record<string, string> = {}): Env {
  const r = Env.safeParse({ ...process.env, ...overrides });
  if (!r.success) {
    throw new Error(`環境變數設定有誤：\n${r.error.issues.map((i) => `  ${i.path.join(".")}：${i.message}`).join("\n")}`);
  }
  return r.data;
}
