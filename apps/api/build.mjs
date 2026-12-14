import { build } from "esbuild";

// 把共用套件打包進來，第三方套件仍由 node_modules 載入
await build({
  entryPoints: ["src/index.ts", "src/db/seed-cli.ts", "src/db/account-cli.ts", "src/vercel.ts"], outdir: "dist", entryNames: "[name]", bundle: true, platform: "node", format: "esm", target: "node22", sourcemap: true,
  plugins: [{ name: "externals", setup: (b) => b.onResolve({ filter: /^[^./]/ }, (a) => (a.path.startsWith("@memo/") || a.kind === "entry-point" ? undefined : { path: a.path, external: true })) }],
});
