import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const api = process.env.MEMO_API ?? "http://127.0.0.1:8787";
export default defineConfig(({ command }) => {
  // 測試時 NODE_ENV=test，打包仍然要用正式版的 React
  if (command === "build") process.env.NODE_ENV = "production";
  return {
  plugins: [react()],
  // 保留原本的 Host，後端的同源檢查才看得到真正的來源
  server: { port: 5173, strictPort: true, proxy: { "/api": { target: api, changeOrigin: false } } },
  build: { chunkSizeWarningLimit: 700 },
  };
});
