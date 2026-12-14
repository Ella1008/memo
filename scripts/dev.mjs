// 同時啟動後端與前端；任何一個結束就一起結束
import { spawn } from "node:child_process";

const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const run = (w) => spawn(npm, ["run", "dev", "-w", w], { stdio: "inherit", shell: process.platform === "win32" });
const procs = [run("@memo/api"), run("@memo/web")];
let done = false;
const stop = (code = 0) => {
  if (done) return;
  done = true;
  process.exitCode = code;
  for (const p of procs) p.kill();
};
for (const p of procs) p.on("exit", (code) => stop(code ?? 0));
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => stop());
console.log("\n  長者端　 http://localhost:5173/elder\n  家屬後台 http://localhost:5173/family\n");
