import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { AwsClient } from "aws4fetch";
import type { Env } from "../env.ts";

export interface Storage {
  put(key: string, bytes: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

class LocalStorage implements Storage {
  constructor(private dir: string) {}
  async put(key: string, bytes: Buffer) {
    const path = join(this.dir, key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes, { mode: 0o600 });
  }
  get(key: string) {
    return readFile(join(this.dir, key));
  }
  delete(key: string) {
    return rm(join(this.dir, key), { force: true });
  }
}

/** 任何 S3 相容服務（AWS S3、MinIO、Cloudflare R2） */
export class S3Storage implements Storage {
  #aws: AwsClient;
  constructor(private base: string, accessKeyId: string, secretAccessKey: string, region: string) {
    this.#aws = new AwsClient({ accessKeyId, secretAccessKey, region, service: "s3" });
  }
  async #call(method: string, key: string, body?: Buffer) {
    const r = await this.#aws.fetch(`${this.base}/${key}`, { method, body: body && new Uint8Array(body) });
    if (!r.ok && !(method === "DELETE" && r.status === 404)) throw new Error(`物件儲存 ${method} 失敗：HTTP ${r.status}`);
    return r;
  }
  async put(key: string, bytes: Buffer) {
    await this.#call("PUT", key, bytes);
  }
  async get(key: string) {
    return Buffer.from(await (await this.#call("GET", key)).arrayBuffer());
  }
  async delete(key: string) {
    await this.#call("DELETE", key);
  }
}

/** 寫入前一律 AES-256-GCM 加密，儲存端（本機或雲端）永遠只看得到密文 */
export class EncryptedStorage implements Storage {
  constructor(private inner: Storage, private key: Buffer) {
    if (key.length !== 32) throw new Error("FILE_ENCRYPTION_KEY 必須是 32 bytes 的 base64");
  }
  async put(key: string, bytes: Buffer) {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", this.key, iv);
    c.setAAD(Buffer.from(key));
    const body = Buffer.concat([c.update(bytes), c.final()]);
    await this.inner.put(key, Buffer.concat([iv, c.getAuthTag(), body]));
  }
  async get(key: string) {
    const raw = await this.inner.get(key);
    const d = createDecipheriv("aes-256-gcm", this.key, raw.subarray(0, 12));
    d.setAAD(Buffer.from(key));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]);
  }
  delete(key: string) {
    return this.inner.delete(key);
  }
}

export function createStorage(env: Env): Storage {
  let key = env.FILE_ENCRYPTION_KEY;
  if (!key) {
    // 開發用：第一次啟動產生金鑰並留在 .data，正式環境由 env.ts 強制要求設定
    const path = join(env.DATA_DIR, "file.key");
    if (existsSync(path)) key = readFileSync(path, "utf8").trim();
    else {
      key = randomBytes(32).toString("base64");
      mkdirSync(env.DATA_DIR, { recursive: true });
      writeFileSync(path, key, { mode: 0o600 });
    }
  }
  const inner =
    env.STORAGE_PROVIDER === "s3"
      ? new S3Storage(`${env.S3_ENDPOINT}/${env.S3_BUCKET}`, env.S3_ACCESS_KEY_ID!, env.S3_SECRET_ACCESS_KEY!, env.S3_REGION)
      : new LocalStorage(join(env.DATA_DIR, "files"));
  return new EncryptedStorage(inner, Buffer.from(key, "base64"));
}
