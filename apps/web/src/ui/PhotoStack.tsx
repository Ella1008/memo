import { useState } from "react";

interface Item { fileId: string; alt: string }

/**
 * 一次顯示一張照片，前後各一張先在背景載好。
 * 每張照片各用一個 <img>：共用同一個的話，瀏覽器會在新照片載完前一直留著舊的，看起來就像每張都一樣。
 */
export function PhotoStack({ items, index }: { items: Item[]; index: number }) {
  const n = items.length;
  const near = new Set([index, (index + 1) % n, (index + n - 1) % n]);
  return <div className="photo-slot">{items.map((p, i) => near.has(i) && <Photo key={p.fileId} {...p} show={i === index} />)}</div>;
}

function Photo({ fileId, alt, show }: Item & { show: boolean }) {
  const [state, setState] = useState<"loading" | "ok" | "failed">("loading");
  const [tries, setTries] = useState(0);
  const src = `/api/files/${fileId}`;
  return (
    <div className="photo-one" hidden={!show}>
      {state !== "failed" && <img src={tries ? `${src}?try=${tries}` : src} alt={alt} onLoad={() => setState("ok")} onError={() => setState("failed")} />}
      {state === "loading" && <p role="status">照片正在打開…</p>}
      {state === "failed" && <div className="photo-failed"><p role="status">這張照片現在打不開</p><button className="btn btn-lg btn-plain" onClick={() => { setTries(tries + 1); setState("loading"); }}>再試一次</button></div>}
    </div>
  );
}
