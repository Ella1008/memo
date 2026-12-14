import nodemailer from "nodemailer";
import type { Env } from "../env.ts";

export type Channel = "inapp" | "sms" | "line" | "email";
export interface Contact {
  name: string;
  phone: string;
  email: string;
  lineUserId: string;
}
export interface NotifyAdapter {
  readonly simulated: boolean;
  send(to: Contact, msg: { title: string; body: string }): Promise<void>;
}

const missing: Record<Channel, (c: Contact) => string | null> = {
  inapp: () => null,
  sms: (c) => (c.phone ? null : "沒有填電話"),
  line: (c) => (c.lineUserId ? null : "沒有填 LINE ID"),
  email: (c) => (c.email ? null : "沒有填 Email"),
};

class MockNotify implements NotifyAdapter {
  readonly simulated = true;
  constructor(private channel: Channel) {}
  async send(to: Contact) {
    const problem = missing[this.channel](to);
    if (problem) throw new Error(problem);
    await new Promise((r) => setTimeout(r, 300));
  }
}
/** 後台通知：資料列寫入後由 SSE 送到家屬畫面，本身就是真的送達 */
class InAppNotify implements NotifyAdapter {
  readonly simulated = false;
  async send() {}
}

async function postOk(url: string, init: RequestInit) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
}

/** 0912-345-678 → +886912345678 */
export const toE164 = (phone: string) => {
  const d = phone.replace(/[^\d+]/g, "");
  return d.startsWith("+") ? d : d.startsWith("0") ? `+886${d.slice(1)}` : `+${d}`;
};

class TwilioSms implements NotifyAdapter {
  readonly simulated = false;
  constructor(private sid: string, private token: string, private from: string) {}
  async send(to: Contact, msg: { title: string; body: string }) {
    const problem = missing.sms(to);
    if (problem) throw new Error(problem);
    await postOk(`https://api.twilio.com/2010-04-01/Accounts/${this.sid}/Messages.json`, {
      method: "POST",
      headers: { authorization: `Basic ${Buffer.from(`${this.sid}:${this.token}`).toString("base64")}` },
      body: new URLSearchParams({ To: toE164(to.phone), From: this.from, Body: `${msg.title}\n${msg.body}` }),
    });
  }
}
/** LINE Notify 已於 2025 年停止服務，所以使用 Messaging API；家人要先加官方帳號為好友 */
class LineMessaging implements NotifyAdapter {
  readonly simulated = false;
  constructor(private token: string) {}
  async send(to: Contact, msg: { title: string; body: string }) {
    const problem = missing.line(to);
    if (problem) throw new Error(problem);
    await postOk("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify({ to: to.lineUserId, messages: [{ type: "text", text: `${msg.title}\n${msg.body}`.slice(0, 5000) }] }),
    });
  }
}
class SmtpEmail implements NotifyAdapter {
  readonly simulated = false;
  #tx;
  constructor(url: string, private from: string) {
    this.#tx = nodemailer.createTransport(url);
  }
  async send(to: Contact, msg: { title: string; body: string }) {
    const problem = missing.email(to);
    if (problem) throw new Error(problem);
    await this.#tx.sendMail({ from: this.from, to: to.email, subject: `［米莫］${msg.title}`, text: msg.body });
  }
}

export type NotifyAdapters = Record<Channel, NotifyAdapter>;
export function createNotify(env: Env): NotifyAdapters {
  return {
    inapp: new InAppNotify(),
    sms: env.SMS_PROVIDER === "twilio" ? new TwilioSms(env.TWILIO_ACCOUNT_SID!, env.TWILIO_AUTH_TOKEN!, env.TWILIO_FROM!) : new MockNotify("sms"),
    line: env.LINE_PROVIDER === "line" ? new LineMessaging(env.LINE_CHANNEL_ACCESS_TOKEN!) : new MockNotify("line"),
    email: env.EMAIL_PROVIDER === "smtp" ? new SmtpEmail(env.SMTP_URL!, env.EMAIL_FROM!) : new MockNotify("email"),
  };
}
