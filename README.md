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
- **台灣／香港／中國大陸官方中文店名主權對照表（`data/zh-name-registry.json`）與繁簡雙向搜尋**
- **中國大陸 GCJ-02 → WGS-84 座標校正與 `sg/zh_CN` 官方簡中頁連結修正**
- **官方當地語言版米其林官網連結轉換**（`/tw/zh_TW/`、`/kr/ko/`、`/hk/zh_HK/`、`/sg/zh_CN/` 等）
- **免金鑰互動地圖（Leaflet）與個人收藏／筆記／當地語言補充（IndexedDB + JSON 匯出匯入）**
- **CSV（UTF-8 BOM）與 Markdown 匯出**

## 方案 2：台灣／香港／中國大陸「官方中文店名」持續對照架構

遵守開放授權與各大平台服務條款（**絕不**將 Google Places、Gemini Grounding、Brave Search 或高德／百度資料批量寫入靜態 JSON），採用以下**零 Token 為主、閉集配對收尾**的增量架構：

1. **6 層免費開放資料漏斗（`npm run sync:zh-names`，0 Token）**：
   - **Layer 1a**：中文維基百科米其林星級餐廳列表（臺灣、香港澳門、上海、北京、廣州）
   - **Layer 1b**：Wikidata SPARQL 開放資料（CC0）
   - **Layer 2a**：香港食環署 `data.gov.hk` 持牌食肆 EN↔TC XML（透過 `LICNO` 牌照號碼一對一關聯）
   - **Layer 2b**：台灣交通部觀光署 `#7779` 餐飲開放資料（電話＋座標比對）
   - **Layer 3**：OpenStreetMap Overpass 鏡像圖資（ODbL；大陸先做 GCJ-02 → WGS-84 校正）
   - **Layer 4**：餐廳自有官方網站 `JSON-LD Restaurant` / `og:site_name` / `<title>`
   - **Layer 5**：同品牌分店繼承（如 `Xin Rong Ji → 新荣记 / 新榮記`）
   - **Layer 6**：零幻覺計分閘門（排除 `有限公司`、`股份有限公司`、飯店本體名等雜訊）＋ `opencc-js` 預先產出繁／簡雙向搜尋欄位（`nameZhTw` / `nameZhCn`）
2. **閉集公開榜單配對工具（CLI ＋ 網頁內「設定 → 中文店名對照」）**：
   - 貼上年度放榜公開純文字中文名單，先以本地 **`pinyin-pro` 拼音＋匈牙利演算法（0 Token）**一對一配對。
   - 若仍有極少數意譯名，可選擇性以 BYOK `gemini-helium`（`store: false`、**不使用 Grounding**）進行閉集集合內配對，並強制驗證輸出必為使用者名單的子集。
3. **版本控管與人工鎖定（`data/zh-name-registry.json`）**：
   - 每次同步只處理新增／異動的極少數餐廳（`upstreamHash` 差異比對）。
   - 手動修正或合併進來的項目會標記 `locked_manual`，自動排程絕不覆蓋。
   - 未解決／待審項目輸出至 `data/zh-name-review-queue.csv`。

## Stage 2：全官方 API 深度防雷分析（BYOK 自帶金鑰）

本網站為公開靜態網頁，**程式碼零金鑰**。填入個人 API Key（僅存本機瀏覽器 `localStorage`）後，即可在單店抽屜中即時執行：

1. **Google Maps JavaScript API (`Places API New`)**
   - 依經緯度、名稱相似度與餐飲 `primaryType` 精準配對（防止誤抓飯店本體而非館內餐廳）
   - 指定該地區 `requestedLanguage`（`zh-TW` / `ko` / `zh-HK` / `zh-CN`）取得官方當地語言店名、地址、即時營業時間、`priceRange`、`paymentOptions`、`reviewSummary` 與最多 5 則樣本評論
2. **Gemini API (`@google/genai` Interactions API，預設 `gemini-helium`)**
   - 平行呼叫 `google_maps` Grounding 與 `google_search` + `url_context`（直接讀取餐廳官網與訂位頁，並注入該城市專屬關鍵字）
   - 以嚴格 JSON Schema 產出 7 大防雷板塊，查無公開資訊時誠實標註「查無公開資訊」

> 遵守 Google Maps Platform 條款：IndexedDB 僅保存個人資料與 `placeId`，不會永久快取 Google Places 的名稱、地址、營業時間或評論內容；無 Google Maps Key 時，Leaflet 僅繪製上游米其林資料集座標。

## 本機開發與資料維護指令

```bash
npm install
npm run sync:data          # 從 ngshiheng/michelin-my-maps 同步名單、套用 zh-name-registry 與 GCJ-02 校正
npm run sync:zh-names      # 執行 6 層 0-Token 開放資料中文店名增量對照
npm run match:zh-list -- --region TW --city Taipei --award bib-gourmand --file list.txt --write
                           # 閉集公開榜單配對（加 --use-llm 並設 GEMINI_API_KEY 可處理剩餘意譯名）
npm run merge:zh-patch -- path/to/patch.json
                           # 將網頁匯出的 Registry Patch 或個人備份併入 data/zh-name-registry.json
npm test                   # 執行單元測試
npm run dev                # 啟動本機開發伺服器
npm run build              # 建置 dist/
```

## 自動與手動同步流程

GitHub Actions 預設於 **每週一 03:00 UTC** 自動同步最新上游資料、執行 `sync:zh-names` 增量補齊（有異動時自動 commit 回 `main` `[skip ci]`），並重新部署至 GitHub Pages。也可隨時至 **Actions → Sync Michelin Data & Deploy GitHub Pages → Run workflow** 手動選擇 `incremental_open_only`、`retry_unresolved` 或 `skip_zh_sync`。

## 5 分鐘安全 API Key 設定重點

1. **務必拆成兩把 Key**：
   - Maps Key：僅啟用 `Maps JavaScript API` 與 `Places API (New)`
   - Gemini Key：僅啟用 `Generative Language API`（Grounding 需開通 Paid Tier，每月含各 5,000 次免費查詢）
2. **HTTP Referrer 限制**：鎖定 `https://vicabon.github.io/*`
3. **每日配額上限與預算警示**：建議在 GCP Console 設定每日呼叫上限與低額警報。

## 致謝與授權

- 基礎餐廳名單：[`ngshiheng/michelin-my-maps`](https://github.com/ngshiheng/michelin-my-maps)（MIT License）
- 開放中文對照來源：維基百科（CC BY-SA 4.0）、Wikidata（CC0）、香港食環署 `data.gov.hk`、台灣交通部觀光署 `#7779`（政府資料開放授權條款）、OpenStreetMap（ODbL）
