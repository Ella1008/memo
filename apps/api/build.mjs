import { build } from "esbuild";

const common = { bundle: true, platform: "node", format: "esm", target: "node22", sourcemap: true, outdir: "dist", entryNames: "[name]" };

// 一般執行：把共用套件打包進來，第三方套件仍由 node_modules 載入
await build({
  ...common,
  entryPoints: ["src/index.ts", "src/db/seed-cli.ts", "src/db/account-cli.ts"],
  plugins: [{ name: "externals", setup: (b) => b.onResolve({ filter: /^[^./]/ }, (a) => (a.path.startsWith("@memo/") || a.kind === "entry-point" ? undefined : { path: a.path, external: true })) }],
});

// Vercel：它的 Node 不允許 require() 載入 ESM 套件，所以第三方套件也一起打包。
// PGlite 要讀旁邊的 wasm 與資料檔，留在 node_modules（用 import 載入，不受影響）
await build({
  ...common,
  entryPoints: ["src/vercel.ts"],
  external: ["@electric-sql/pglite", "@electric-sql/pglite/*", "pg-native"],
  banner: { js: 'import { createRequire as __cr } from "node:module"; import { fileURLToPath as __fu } from "node:url"; import { dirname as __dn } from "node:path"; const require = __cr(import.meta.url); const __filename = __fu(import.meta.url); const __dirname = __dn(__filename);' },
});
