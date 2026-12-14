import { SOS_LABEL, twTime, type LatLng } from "@memo/shared";
import { and, eq } from "drizzle-orm";
import { notifications, sosEvents, tripLogs, trips } from "../db/schema.ts";
import type { Ctx } from "./context.ts";
import { notifyFamily } from "./notifications.ts";
import { loadElder } from "./trips.ts";

export const mapLink = (p: LatLng) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;

export async function raiseSos(
  ctx: Ctx, elderId: string,
  input: { kind: keyof typeof SOS_LABEL; position: LatLng | null; tripId: string | null },
) {
  const elder = await loadElder(ctx, elderId);
  const now = ctx.clock.now();
  const [trip] = input.tripId ? await ctx.db.select().from(trips).where(and(eq(trips.id, input.tripId), eq(trips.elderId, elderId))) : [];
  const detail = [
    `${twTime(now)} ${elder.name}按了「${SOS_LABEL[input.kind]}」。`,
    trip && `正要去：${trip.destinationName}（${trip.address}）。`,
    input.position ? `現在位置：${mapLink(input.position)}` : (input.kind === "lost" || input.kind === "share_location") && "目前抓不到位置，請直接打電話。",
    input.kind === "call_119" && "長者已確認要撥打 119，請立刻聯絡。",
  ].filter(Boolean).join("\n");

  const [event] = await ctx.db.insert(sosEvents).values({ elderId, kind: input.kind, position: input.position, tripId: trip?.id ?? null, detail, createdAt: now }).returning();
  if (trip && input.kind === "lost") {
    await ctx.db.insert(tripLogs).values({ elderId, tripId: trip.id, type: "lost", detail: "長者按了「我迷路了」", createdAt: now });
  }
  await notifyFamily(ctx, elderId, { severity: "urgent", title: `${elder.nickname}求助：${SOS_LABEL[input.kind]}`, body: detail, refType: "sos", refId: event!.id });
  ctx.bus.changed(elderId, "sos", "trips");
  return event!;
}

export const sosDeliveries = (ctx: Ctx, elderId: string, sosId: string) =>
  ctx.db
    .select({ id: notifications.id, recipient: notifications.recipient, channel: notifications.channel, status: notifications.status, simulated: notifications.simulated, error: notifications.error })
    .from(notifications)
    .where(and(eq(notifications.elderId, elderId), eq(notifications.refType, "sos"), eq(notifications.refId, sosId)));
