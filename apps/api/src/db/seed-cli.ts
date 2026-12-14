import { loadEnv } from "../env.ts";
import { createCtx } from "../services/context.ts";
import { openDb } from "./client.ts";
import { seedDemo } from "./seed.ts";

const env = loadEnv();
const { db, close } = await openDb(env);
await seedDemo(createCtx(env, db, console));
await close();
console.log("已寫入展示資料（虛構長者王奶奶）");
