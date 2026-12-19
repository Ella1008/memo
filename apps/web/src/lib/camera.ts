/** 打開前鏡頭。打不開時丟出 CameraError，直接說明原因和怎麼處理，畫面照著顯示 */
export class CameraError extends Error {
  /** say 念給長者聽；message 是給旁邊家人看的處理方法 */
  constructor(public say: string, fix: string) { super(fix); }
}

const reason = (e: unknown) => {
  const name = e instanceof Error ? e.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return new CameraError("瀏覽器沒有讓我用鏡頭。", "請家人按網址列旁邊的圖示，把「相機」改成「允許」，再按「再試一次」。如果是從 LINE 打開的，請改用 Chrome、Edge 或 Safari。");
  if (name === "NotFoundError") return new CameraError("這台機器找不到鏡頭。", "請確認鏡頭有接好、沒有被關掉，再按「再試一次」。");
  if (name === "NotReadableError" || name === "AbortError") return new CameraError("鏡頭被別的程式用走了。", "請先關掉 Teams、Zoom、LINE 通話，或其他開著鏡頭的分頁，再按「再試一次」。");
  return new CameraError("鏡頭現在打不開。", "請重新整理頁面，再按「再試一次」。");
};

export async function openCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new CameraError("這個瀏覽器不能開鏡頭。", "請改用 Chrome、Edge 或 Safari，網址要用 https 開頭。");
  try {
    return await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 } } });
  } catch (e) { throw reason(e); }
}

/** 相機拍的檔案常常太大傳不上去，縮到長邊 1600 再存成 JPEG */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("toBlob"))), "image/jpeg", 0.9));
}
