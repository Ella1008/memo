export class ApiError extends Error {
  constructor(message: string, public status: number, public code: string, public data: Record<string, unknown> = {}) {
    super(message);
  }
}
export const isOffline = (e: unknown) => e instanceof ApiError && e.code === "offline";

export async function api<T = { ok: true }>(path: string, init: { method?: "POST" | "PUT" | "DELETE"; body?: unknown; form?: FormData } = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/api${path}`, {
      method: init.method ?? (init.body !== undefined || init.form ? "POST" : "GET"),
      ...(init.form ? { body: init.form } : init.body !== undefined ? { body: JSON.stringify(init.body), headers: { "content-type": "application/json" } } : {}),
    });
  } catch {
    throw new ApiError("現在沒有網路", 0, "offline");
  }
  if (r.status === 413) throw new ApiError("檔案太大，請換小一點的檔案", 413, "too_large");
  const data = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  // 開發伺服器代理不到 API 時也算連不上
  if (!data) throw new ApiError("現在連不上米莫的主機", 0, "offline");
  if (!r.ok) throw new ApiError(String(data.error ?? "沒有成功，請再試一次"), r.status, String(data.code ?? "error"), data);
  return data as T;
}
export const message = (e: unknown) => (e instanceof Error ? e.message : "沒有成功，請再試一次");

/** 出門時最需要的文字資料，網路斷了還看得到 */
export async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const k = `memo.cache.${key}`;
  try {
    const v = await load();
    localStorage.setItem(k, JSON.stringify(v));
    return v;
  } catch (e) {
    const old = localStorage.getItem(k);
    if (old && isOffline(e)) return JSON.parse(old) as T;
    throw e;
  }
}
export const clearCached = () => {
  for (const k of Object.keys(localStorage)) if (k.startsWith("memo.cache.")) localStorage.removeItem(k);
};
