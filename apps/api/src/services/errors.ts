/** 訊息會直接顯示給使用者，所以用看得懂的中文寫 */
export class AppError extends Error {
  constructor(public status: number, message: string, public code = "error", public extra: Record<string, unknown> = {}) {
    super(message);
  }
}
export const notFound = (what: string) => new AppError(404, `找不到${what}`, "not_found");
