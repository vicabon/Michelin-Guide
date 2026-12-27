# 米其林指南雙語探索 & 防雷實測（Michelin Guide Explorer）

個人自用的米其林指南探索與深度防雷分析網頁應用，部署於 **GitHub Pages**，並透過 **GitHub Actions 持續同步 MIT 授權開源資料集 [`ngshiheng/michelin-my-maps`](https://github.com/ngshiheng/michelin-my-maps)**（全球 20,000+ 家米其林餐廳）。

> 線上網址：https://vicabon.github.io/Michelin-Guide/

## 為什麼改以 `ngshiheng/michelin-my-maps` 作為上游名單？

米其林官網（`guide.michelin.com`）設有 AWS WAF 反機器人驗證（`x-amzn-waf-action: challenge`），本專案不繞過 WAF，改以穩定更新、MIT 授權的 [`ngshiheng/michelin-my-maps`](https://github.com/ngshiheng/michelin-my-maps) 為基礎名單，每週自動同步並客製化加上：

- **6 大優先城市預設分頁**：台北市（可切換是否含新北市）、高雄市、首爾、釜山、香港、新加坡
- **全球探索模式**：支援按需載入全球 54 個國家／地區分片，可手動搜尋任何城市
- **完整 6 種米其林評級模型**：三星、二星、一星、必比登推薦、入選餐廳，以及獨立可疊加的 **米其林綠星（Green Star）** 標章
- **109 種優先城市料理雙語對照字典**（繁體中文、港式繁體、簡體中文、韓文、英文）
- **19 種米其林設施門檻標籤**（醒目標註 `僅收現金`、`不收信用卡`、`可自帶酒水`、`須脫鞋入內` 等）
- **官方當地語言版米其林官網連結轉換**（`/tw/zh_TW/`、`/kr/ko/`、`/hk/zh_HK/`、`/sg/zh_CN/` 等）
- **免金鑰互動地圖（Leaflet）與個人收藏／筆記／當地語言補充（IndexedDB + JSON 匯出匯入）**
- **CSV（UTF-8 BOM）與 Markdown 匯出**

## Stage 2：全官方 API 深度防雷分析（BYOK 自帶金鑰）

本網站為公開靜態網頁，**程式碼零金鑰**。填入個人 API Key（僅存本機瀏覽器 `localStorage`）後，即可在單店抽屜中即時執行：

1. **Google Maps JavaScript API (`Places API New`)**
   - 依經緯度、名稱相似度與餐飲 `primaryType` 精準配對（防止誤抓飯店本體而非館內餐廳）
   - 指定該地區 `requestedLanguage`（`zh-TW` / `ko` / `zh-HK` / `zh-CN`）取得官方當地語言店名、地址、即時營業時間、`priceRange`、`paymentOptions`、`reviewSummary` 與最多 5 則樣本評論
2. **Gemini API (`@google/genai` Interactions API，預設 `gemini-helium`)**
   - 平行呼叫 `google_maps` Grounding 與 `google_search` + `url_context`（直接讀取餐廳官網與訂位頁，並注入該城市專屬關鍵字，如台北 `inline`、首爾／釜山 `캐치테이블 / 브레이크타임 / 콜키지`、香港 `加一 / 茶芥 / 切餅費`、新加坡 `++ / GST / PayNow`）
   - 以嚴格 JSON Schema 產出 7 大防雷板塊（雙語檔案與推薦餐點、近 3 個月口味真實度、招牌與地雷對照、營業時間與彈性店休風險、訂位與取消規範、實際消費區間、隱藏門檻檢核表），查無公開資訊時誠實標註「查無公開資訊」

> 遵守 Google Maps Platform 條款：IndexedDB 僅保存個人資料與 `placeId`，不會永久快取 Google Places 的名稱、地址、營業時間或評論內容；無 Google Maps Key 時，Leaflet 僅繪製上游米其林資料集座標。

## 本機開發指令

```bash
npm install
npm run sync:data   # 從 ngshiheng/michelin-my-maps 抓取最新名單並產生城市與全球 JSON 分片
npm test            # 執行單元測試
npm run dev         # 啟動本機開發伺服器
npm run build       # 建置 dist/
```

## 手動更新最新米其林名單

GitHub Actions 預設於 **每週一 03:00 UTC** 自動同步最新上游資料並重新部署；也可隨時至 GitHub Repo 的 **Actions → Sync Michelin Data & Deploy GitHub Pages → Run workflow** 手動立即觸發同步。

## 5 分鐘安全 API Key 設定重點

1. **務必拆成兩把 Key**：
   - Maps Key：僅啟用 `Maps JavaScript API` 與 `Places API (New)`
   - Gemini Key：僅啟用 `Generative Language API`（Grounding 需開通 Paid Tier，每月含各 5,000 次免費查詢）
2. **HTTP Referrer 限制**：鎖定 `https://vicabon.github.io/*`
3. **每日配額上限與預算警示**：建議在 GCP Console 設定每日呼叫上限與低額警報。

## 致謝與授權

基礎餐廳名單來自 [`ngshiheng/michelin-my-maps`](https://github.com/ngshiheng/michelin-my-maps)（MIT License）。
