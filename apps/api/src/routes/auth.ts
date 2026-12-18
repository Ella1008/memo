import { FaceDemoLogin, FamilyLogin, PinLogin } from "@memo/shared";
import type { FastifyInstance } from "fastify";
import { DEMO } from "../db/seed.ts";
import { closeSession, loginFaceDemo, loginFamily, loginPin, sessionOf } from "../services/auth.ts";
import type { Ctx } from "../services/context.ts";

export function authRoutes(app: FastifyInstance, ctx: Ctx) {
  const limit = { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } };

  app.get("/api/config", async (req) => ({
    now: ctx.clock.now().toISOString(),
    elder: !!(await sessionOf(ctx, req, "elder")),
    family: !!(await sessionOf(ctx, req, "family")),
    demo: ctx.env.DEMO_TOOLS ? { deviceCode: DEMO.deviceCode, pin: DEMO.pin, email: DEMO.email, password: DEMO.password } : null,
    // 瀏覽器金鑰本來就會公開，靠 HTTP referrer 與 API 限制保護；伺服器金鑰永遠不會出現在這裡
    mapsBrowserKey: ctx.env.MAPS_PROVIDER === "google" ? ctx.env.GOOGLE_MAPS_BROWSER_KEY : null,
    providers: {
      ai: ctx.ai.name, maps: ctx.mapsProvider.simulated ? "mock" : "google",
      sms: ctx.notify.sms.simulated ? "mock" : "twilio", line: ctx.notify.line.simulated ? "mock" : "line", email: ctx.notify.email.simulated ? "mock" : "smtp",
      robot: "mock", music: "mock", asr: ctx.asr?.name ?? "browser",
    },
  }));
  app.post("/api/auth/family", limit, async (req, reply) => {
    const b = FamilyLogin.parse(req.body);
    await loginFamily(ctx, reply, b.email, b.password);
    return { ok: true };
  });
  app.post("/api/auth/pin", limit, async (req, reply) => {
    const b = PinLogin.parse(req.body);
    await loginPin(ctx, reply, b.deviceCode, b.pin);
    return { ok: true };
  });
  app.post("/api/auth/face-demo", limit, async (req, reply) => {
    await loginFaceDemo(ctx, reply, FaceDemoLogin.parse(req.body).deviceCode);
    return { ok: true };
  });
  for (const kind of ["elder", "family"] as const) {
    app.post(`/api/auth/${kind}/logout`, async (req, reply) => {
      await closeSession(ctx, req, reply, kind);
      return { ok: true };
    });
  }
}
