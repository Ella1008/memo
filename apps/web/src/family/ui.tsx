import { useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { message } from "../lib/api.ts";

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

/** 送出表單的共同流程：忙碌狀態、錯誤訊息、成功後關閉 */
export function useSubmit(action: () => Promise<unknown>, onDone?: () => void) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError("");
    try {
      await action();
      await qc.invalidateQueries();
      onDone?.();
    } catch (err) { setError(message(err)); }
    setBusy(false);
  };
  return { busy, error, submit };
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide ? "wide" : ""} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <header><h2>{title}</h2><button type="button" className="icon-btn" aria-label="關閉" onClick={onClose}><X /></button></header>
      {children}
    </dialog>
  );
}

/** 刪除要按兩次，不用瀏覽器的對話框 */
export function ConfirmButton({ label, ask, onConfirm, className = "link-danger" }: { label: string; ask: string; onConfirm: () => Promise<unknown>; className?: string }) {
  const [armed, setArmed] = useState(false);
  const { busy, error, submit } = useSubmit(onConfirm, () => setArmed(false));
  if (error) return <span className="error" role="alert">{error}</span>;
  if (!armed) return <button type="button" className={className} onClick={() => setArmed(true)}>{label}</button>;
  return <span className="confirm-inline">{ask}<button type="button" className="link-danger" disabled={busy} onClick={() => void submit()}>確定{label}</button><button type="button" className="link" onClick={() => setArmed(false)}>取消</button></span>;
}

/** 通知內文裡的地圖網址變成可以點的連結 */
export function Linked({ text }: { text: string }) {
  return text.split(/(https:\/\/www\.google\.com\/maps\/\S+)/).map((s, i) => (i % 2 ? <a key={i} href={s} target="_blank" rel="noreferrer">在地圖上看位置</a> : s));
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;
/** 放在 <ul> 裡面的空白說明 */
export const EmptyItem = ({ children }: { children: ReactNode }) => <li className="empty">{children}</li>;
export const Simulated = ({ on, label = "模擬" }: { on: boolean; label?: string }) => (on ? <span className="tag">{label}</span> : null);
export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <section className="section"><header><h2>{title}</h2>{action}</header>{children}</section>;
}
export function ListInput({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [text, setText] = useState(value.join("、"));
  return <input value={text} placeholder={placeholder} onChange={(e) => { setText(e.target.value); onChange(e.target.value.split(/[、,，]/).map((s) => s.trim()).filter(Boolean)); }} />;
}
