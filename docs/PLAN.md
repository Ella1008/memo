# 米莫 Memo 開發規劃

## 架構

```
長者端 /elder（16:9 觸控）─┐            ┌─ PostgreSQL（開發：內嵌 PGlite）
                          ├─ HTTP ─ API ─┼─ Adapter：Claude / Google Maps / LINE / 簡訊 / Email / 物件儲存 / 機器人
家屬後台 /family ─────────┘   ↑          └─ 排程器（每秒檢查，結果寫入資料庫）
                              └─ SSE 即時推送
```

- `packages/shared`：zod 契約、台灣時間、出發時間計算、導航引擎、語音意圖。前後端共用，全部是純函式。
- `apps/api`：Fastify。所有金鑰只存在這裡。
- `apps/web`：Vite + React，同一個網站有兩個入口。

## 幾個關鍵決定

| 決定 | 原因 |
|---|---|
| 提醒由後端排程並寫成 `reminder_occurrences`，以唯一鍵去重 | 重開機不會漏掉，也不會重複叫長者 |
| 同一位長者一次只跳一個提醒，其他排隊 | 07:00 同時有早餐、回診、備藥時，畫面不互相覆蓋，90 秒計時也才公平 |
| 時鐘可注入 | 「隔天 07:00」「90 秒未回應」可以在測試裡真的跑一遍 |
| 語音目的地由 Claude 挑，但結果必須在後端給的候選清單內 | 模型無法把長者帶到清單外的地方 |
| 所有導航都先建立「待確認」行程，長者說「是」才開始 | 不確定時不猜 |
| 家屬寫的走法逐步由長者確認前進；只有家屬在地圖標過位置的步驟才用 GPS 自動前進 | 文字說明沒有座標，用比例猜位置會在錯的路口叫長者轉彎 |
| 走路時間取「地圖時間 × 步速係數」與「家屬預估」較長者 | 地圖用一般成人步速，對長者太樂觀 |

## 里程碑與對應程式

| 里程碑 | 內容 | 位置 |
|---|---|---|
| M0 | 骨架、docker-compose、CI、schema、種子資料 | 根目錄、`apps/api/src/db` |
| M1 | 認證與角色、後台基礎、長者首頁與登入 | `routes/auth.ts`、`routes/family.ts`、`web/src/elder` |
| M2 | 提醒排程與推送、求助、電量回充 | `services/scheduler.ts`、`services/occurrences.ts` |
| M3 | 回憶時光、老歌、聊天 | `services/chat.ts`、`adapters/ai-*.ts` |
| M4 | Google 地圖模組 B1–B7 | `adapters/maps-*.ts`、`services/travel.ts`、`services/trips.ts` |
| M5 | 每日報告、拍照、通知、隱私同意 | `services/report.ts`、`adapters/notify.ts` |
| M6 | 測試、無障礙、部署文件、真實／模擬清單 | `e2e/`、`docs/` |
