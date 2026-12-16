# 部署與金鑰設定

| | Vercel 展示版 | Docker 主機 |
|---|---|---|
| 用途 | 給人試用介面 | 真的給長者使用 |
| 資料 | 放在記憶體，閒置後回到初始狀態 | PostgreSQL，永久保存 |
| 提醒 | 有人開著畫面時才會響 | 全天執行 |

## Vercel 展示版

推送到 GitHub 的 `main` 就會自動部署。不需要設定環境變數，沒有 `DATABASE_URL` 時會自動使用虛構長者的展示資料。

**網址是公開的，展示帳號也是公開的。不要放真實長者的照片、地址或電話。**

限制：

- 一段時間沒人使用後，資料會重設，需要重新登入。重新部署也一樣。
- 同時使用的人很多時，Vercel 可能多開一個執行個體，兩邊的資料不會同步。
- 單一檔案上限 4.5 MB。
- 所有試用的人共用同一位展示長者，會看到彼此的操作。

設定在 [vercel.json](../vercel.json)，函式入口是 [apps/api/src/vercel.ts](../apps/api/src/vercel.ts)。

## 正式部署

需要一台能執行 Docker 的主機和一個有 HTTPS 的網域。**定位、相機、麥克風、離線功能都必須在 HTTPS 下才能使用。**

1. 建立設定檔：

   ```bash
   cp .env.example .env
   openssl rand -hex 24      # 填到 POSTGRES_PASSWORD
   openssl rand -base64 32   # 填到 FILE_ENCRYPTION_KEY，另外備份一份
   ```

   在 `.env` 設定 `TRUST_PROXY=true`。`FILE_ENCRYPTION_KEY` 遺失後，照片無法還原。

2. 啟動：`docker compose up -d --build`

3. 建立帳號。密碼由系統產生，只顯示一次：

   ```bash
   docker compose run --rm app node apps/api/dist/account-cli.js \
     --elder 王秀蘭 --nickname 王奶奶 --birth-year 1942 --family 王小美 --email you@example.com
   ```

   家屬是法定代理人時加上 `--guardian`，才能代替長者決定隱私設定。

4. 設定反向代理，把網域轉到 `127.0.0.1:8787`。Caddy 的設定：

   ```
   memo.example.com {
     reverse_proxy 127.0.0.1:8787 {
       flush_interval -1
     }
   }
   ```

   即時提醒靠長連線推送。用 nginx 時要關閉緩衝（`proxy_buffering off`），`proxy_read_timeout` 設 60 秒以上，並帶上 `Host` 與 `X-Forwarded-For`。

資料庫結構會在啟動時自動更新。請定期備份 PostgreSQL 與 `files` volume。

**只能執行一個 app 容器。** 提醒不會重複，但即時推送只在同一個程序內傳遞，多開會有人收不到。需要擴充時，先把 `bus.ts` 換成 Postgres `LISTEN/NOTIFY` 或 Redis。

## 米莫螢幕（長者端）

用 Chrome 全螢幕模式開啟：

```bash
chrome --kiosk --autoplay-policy=no-user-gesture-required https://memo.example.com/elder
```

- 沒有 `--autoplay-policy` 這個參數，重新開機後要先碰一下螢幕，米莫才能出聲。
- 第一次使用時允許麥克風、相機、定位。
- 第一次登入要輸入後台「長者資料」裡的裝置碼。
- 請關閉系統睡眠。螢幕睡著時提醒不會出聲，90 秒後會通知照護者。

## 金鑰

全部只放在 `.env`，它已經列在 `.gitignore`。

### Claude

設定 `AI_PROVIDER=claude` 與 `ANTHROPIC_API_KEY`。預設模型是 `claude-opus-5-5`，可用 `ANTHROPIC_MODEL` 更換。呼叫失敗時會自動改用模擬回覆，畫面會標示。

### Gemini

設定 `AI_PROVIDER=gemini` 與 `GEMINI_API_KEY`（在 Google AI Studio 建立）。預設模型是 `gemini-3.5-flash-lite`，可用 `GEMINI_MODEL` 更換。

主要模型忙碌（503）、超過額度（429）或逾時，會等一秒再試一次，還是失敗就改用 `GEMINI_FALLBACK_MODEL`（預設 `gemini-3.1-flash-lite`，設成空白就不用備援模型），最後才改用模擬回覆，畫面會標示。金鑰錯誤（401、403）不會重試。換模型時後端會記一筆警告。

### Google 地圖

在 Google Cloud 建立**兩把**金鑰：

| 金鑰 | 應用程式限制 | 只開這些 API |
|---|---|---|
| `GOOGLE_MAPS_SERVER_KEY` | IP 位址：主機的對外 IP | Places API (New)、Geocoding API、Routes API |
| `GOOGLE_MAPS_BROWSER_KEY` | HTTP referrer：`https://memo.example.com/*` | Maps JavaScript API |

瀏覽器金鑰會出現在網頁上，這是 Google 的設計，所以一定要設 referrer 限制。然後設定 `MAPS_PROVIDER=google`。

費用有兩道限制：程式依 `MAPS_DAILY_BUDGET_USD` 停止呼叫並改用快取與家屬寫的走法；另外請在 Google Cloud 設定每日配額與預算通知。地圖顯示（Maps JavaScript API）由瀏覽器直接載入，不在程式的上限內，只能靠 Google Cloud 的配額。

### 通知

- **LINE**：在 LINE Developers 建立 Messaging API channel。家屬要先加官方帳號好友，再把 `U` 開頭的使用者 ID 填到後台「家人與照護者」。
- **簡訊**：Twilio。寄到台灣需要先確認寄件號碼的限制。
- **Email**：`SMTP_URL=smtps://帳號:密碼@主機:465`。

## 切換成真實服務後，請逐項確認

- [ ] 後台新增地點：自動完成有結果，地圖位置正確
- [ ] 長者端說「帶我去看醫生」：有先確認，路線與步驟合理
- [ ] 實際走一趟：會自動換步，抵達後後台有紀錄
- [ ] 按「我迷路了」：每位家人都真的收到，位置連結打得開
- [ ] 和米莫聊天：沒有出現「AI 模擬回覆」
- [ ] 一則提醒放著不回應：90 秒後照護者收到通知
- [ ] 每日報告能寄到 Email 與 LINE
- [ ] 拔掉網路：求助畫面仍有電話，帶路步驟還在
