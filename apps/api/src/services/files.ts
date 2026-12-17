import { eq } from "drizzle-orm";
import { files } from "../db/schema.ts";
import type { Ctx } from "./context.ts";
import { AppError } from "./errors.ts";
import { sha256 } from "./security.ts";

/** 依檔頭判斷格式，不相信瀏覽器送來的 mime。SVG 可夾帶腳本，不接受上傳。 */
export function sniff(b: Buffer): { mime: string; media: "photo" | "video" | "audio" } | null {
  const ascii = (a: number, z: number) => b.subarray(a, z).toString("latin1");
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", media: "photo" };
  if (ascii(1, 4) === "PNG") return { mime: "image/png", media: "photo" };
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { mime: "image/webp", media: "photo" };
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return { mime: "audio/wav", media: "audio" };
  if (ascii(4, 8) === "ftyp") return ascii(8, 11) === "M4A" ? { mime: "audio/mp4", media: "audio" } : /^(heic|heix|mif1|avif)/.test(ascii(8, 12)) ? null : { mime: "video/mp4", media: "video" };
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { mime: "video/webm", media: "video" };
  if (ascii(0, 3) === "ID3" || (b[0] === 0xff && (b[1]! & 0xe6) === 0xe2)) return { mime: "audio/mpeg", media: "audio" };
  if (ascii(0, 4) === "OggS") return { mime: "audio/ogg", media: "audio" };
  return null;
}

/** id 只給示範資料用：每個伺服器各自建立時編號一樣，照片網址換到哪個伺服器都打得開 */
export async function saveFile(ctx: Ctx, elderId: string, bytes: Buffer, mime: string, id: string = crypto.randomUUID()) {
  const key = `${elderId}/${id}`;
  await ctx.storage.put(key, bytes);
  const [row] = await ctx.db.insert(files).values({ id, elderId, key, mime, size: bytes.length, sha256: sha256(bytes), createdAt: ctx.clock.now() }).returning();
  return row!;
}

export async function saveUpload(ctx: Ctx, elderId: string, bytes: Buffer, allow: ("photo" | "video" | "audio")[]) {
  const kind = sniff(bytes);
  if (!kind || !allow.includes(kind.media)) throw new AppError(415, "這個檔案格式不支援。照片請用 JPG、PNG 或 WebP。", "bad_file");
  return { file: await saveFile(ctx, elderId, bytes, kind.mime), media: kind.media };
}

export async function removeFile(ctx: Ctx, id: string) {
  const [f] = await ctx.db.delete(files).where(eq(files.id, id)).returning();
  if (f) await ctx.storage.delete(f.key);
}
