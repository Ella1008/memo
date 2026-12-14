import { parseArgs } from "node:util";
import { loadEnv } from "../env.ts";
import { createAccount, NewAccount } from "../services/accounts.ts";
import { createCtx } from "../services/context.ts";
import { openDb } from "./client.ts";

const USAGE = `用法：
  npm run account:create -- --elder 王秀蘭 --nickname 王奶奶 --birth-year 1942 --family 王小美 --email you@example.com [--guardian]

  --guardian  這位家屬是法定代理人，可以代替長者決定隱私設定`;

const { values: v } = parseArgs({ options: { elder: { type: "string" }, nickname: { type: "string" }, "birth-year": { type: "string" }, family: { type: "string" }, email: { type: "string" }, guardian: { type: "boolean", default: false } } });
const input = NewAccount.safeParse({ elderName: v.elder, nickname: v.nickname ?? v.elder, birthYear: v["birth-year"], familyName: v.family, email: v.email, guardian: v.guardian });
if (!input.success) {
  console.error(`${input.error.issues.map((i) => `${i.path.join(".")}：${i.message}`).join("\n")}\n\n${USAGE}`);
  process.exit(1);
}
const env = loadEnv();
const { db, close } = await openDb(env);
try {
  const r = await createAccount(createCtx(env, db, console), input.data);
  console.log(`帳號建立好了。下面的密碼只顯示這一次，請記下來：

  米莫裝置碼　　${r.deviceCode}
  長者登入密碼　${r.pin}
  家屬 Email　　${input.data.email}
  家屬密碼　　　${r.password}

登入後台後，請到「長者資料」重設長者密碼，到「隱私與同意」改掉家屬密碼。`);
} finally {
  await close();
}
