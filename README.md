# 2026 台灣地方選舉與公投戰情室

V2 在原有 V0.1 縣市長雙地圖與 22 縣市官方讀取器上，增加九類地方公職選舉的五個類別群組、全國性公投第 22 案、官方樣本選區查詢與候選人搜尋。**目前屬部分資料版本，尚未達完整 V2 發布條件，也未公開部署。**資料覆蓋以 `/api/v2/catalog` 即時回應為準：縣市長 22/22；議員、新竹竹北／烏來區長、竹北／烏來／茂林代表、板橋鄉雲里長僅為已驗證樣本；全國性公投第 22 案有 1/1 全國結果頁。其他選區與候選人不會以推測資料補齊。詳見[來源清單](reports/source-inventory.md)與[交叉驗證](reports/validation.md)。

沿用 V0.1 的深色儀表板、雙地圖、縣市明細、政黨圖例與淺色模式。地圖已改為 22 縣市真實界線。預設不顯示舊 `snapshot.json` 的票數；該檔未能逐項追溯，須按「載入未驗證轉載快照」才會展示。

## 本機啟動

需要 Node.js 20 以上（部署固定使用 22），不需安裝套件：

```sh
node server.mjs
```

開啟 <http://127.0.0.1:8000/>。伺服器需要對 `vote.cec.gov.tw:443` 的 DNS 與 HTTPS 外連權限；若來源不可用，畫面會明示錯誤，保留本次程序中最後一筆通過驗證的官方資料。直接開 `index.html` 可以離線看介面及 2022 地圖，但不會當作即時資料。

`GET /api/election` 是本站的正規化 JSON 端點，不是中選會 JSON API。中選會實際資料是 22 個縣市長 `TC/*.html` 頁。端點回傳 `{ status, data, meta }`：`status` 為 `connected`、`stale` 或 `unavailable`；`data` 含 `asOf`、`done`、`total`、22 筆 `counties`、候選人票數和來源資訊；`meta` 含來源、擷取時間、來源資料年齡、下次嘗試時間與錯誤。沒有任何已驗證資料時回 503；保留舊有效資料時回 200 並標 `stale`。

V2 同源端點：`GET /healthz`、`GET /api/v2/catalog`、`GET /api/v2/results?category=councilor&contestId=T1%2F65000020000000000`、`GET /api/v2/search?q=%E5%8F%B0%E5%8C%97`。類別為 `mayor`、`councilor`、`township-chief`、`representative`、`village-chief`、`referendum`。`coverage` 數的是已解析的**選區**，不是候選人；預期總數不明時為 `null`，狀態不會標成完整。`officialElected` 與公投 `thresholdStatus` 無官方公告來源時保持 `null`；全站回報只表示 `all-reporting`。瀏覽器可用 `category`、`contestId`、`q`、`county` URL 參數分享目前畫面。搜尋只涵蓋已核對的選區；臺／台可互通。

重啟時，伺服器會驗證已提交的 `artifacts/sample-response.json` 作為**唯讀、過期的 2026-11-28 官方觀察存檔**。它有明確來源時間與 `meta.archiveFallback: true`，不會偽裝成當前資料；成功重新取得中選會頁面後才由新資料取代。其他 V2 樣本頁在程序內共用 60 秒快取與失敗退避，重新啟動後會依序重讀官方來源。

後端共用 60 秒快取、10 秒超時與最長 5 分鐘退避，不會讓每位訪客各自對官方站發出 22 個請求。來源頁面標示每分鐘更新；本站以實際來源時間判斷新鮮度，不能把 HTTP 200 或投開票所全數回報解讀為正式當選。前端每 60 秒讀取本站端點；可暫停、手動重試、匯入或匯出 JSON。

## 測試與實測證據

```sh
node --test
curl -i http://127.0.0.1:8000/api/election
RUN_BROWSER=1 node --test test/browser.test.mjs
node harness/smoke.mjs http://127.0.0.1:8000
node harness/validate-official.mjs http://127.0.0.1:8000
```

`node --test` 覆蓋 HTML 解析、平手／未回報、錯誤回應、22 縣市站數加總、快取與失敗時保留舊值；瀏覽器測試需要運行中的伺服器及 Chrome（非 macOS 須設 `CHROME_PATH`）。2026-11-28 23:23（臺灣時間）獨立讀取 22 個官方頁，全部為同一來源時間，站數合計 **18,238／18,248**；臺北、新北、臺中、高雄與嘉義市候選人票數逐項核對見 [RESEARCH_REPORT.md](RESEARCH_REPORT.md)。另一次站點實測在 23:27 取得 22 縣市 **18,240／18,248**，詳見 [VALIDATION_REPORT.md](VALIDATION_REPORT.md)。網站畫面見[桌面](artifacts/live-dashboard.png)與[手機](artifacts/mobile-dashboard.png)實際操作截圖。官方資料會變動，這些數字只代表所列觀察時間。

## 資料與圖資

- [中選會 2026 計票入口](https://vote.cec.gov.tw/2026-local/zh-TW/indexP.html)：官方縣市長頁 `GET text/html`，每分鐘更新；詳見研究報告的 22 個網址與 HTML 欄位。
- [中選會 2022 資料庫](https://db.cec.gov.tw/)：2022 選舉週期最終版圖；嘉義市黃敏惠為 12 月 18 日重行選舉。
- [Taiwan.md 圖資](https://taiwan.md/taiwan-shape/)：`taiwan-country.topo.json` 的 22 縣市界線，源自 Waiting/taiwan-vue-components，MIT 授權；已轉為內嵌 SVG 路徑，保留離島插圖。
- `snapshot.json`：V0.1 的 19:07 轉載快照，缺可重現的原始封存，僅供明示未驗證的參考。

## 部署

將本資料夾放到能執行 Node.js 20+ 且可外連中選會 HTTPS 的主機，設 `PORT`（可選）後以 `node server.mjs` 啟動，前置 HTTPS 反向代理並將 `/` 與 `/api/election` 同源轉發。可設 `HOST=0.0.0.0` 供代理連線。健康檢查為 `/api/health`。建議用 systemd、容器或平台程序管理保持服務執行。

Linux 主機可將程式放在 `/opt/election-warroom`，建立僅能讀取程式的 `warroom` 使用者，並設定 `/etc/systemd/system/election-warroom.service`：

```ini
[Unit]
Description=Taiwan Election War Room
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=warroom
WorkingDirectory=/opt/election-warroom
Environment=HOST=127.0.0.1
Environment=PORT=8000
ExecStart=/usr/bin/node /opt/election-warroom/server.mjs
Restart=on-failure
RestartSec=10

[Install]
WantedBy=multi-user.target
```

執行 `sudo systemctl daemon-reload && sudo systemctl enable --now election-warroom`。在 Nginx 的 HTTPS `server` 區塊中設定同源代理：

```nginx
location / {
    proxy_pass http://127.0.0.1:8000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

先確認 `curl -f http://127.0.0.1:8000/healthz`，再確認公開 HTTPS 的 `/api/election` 與 V2 端點有正確來源時間及狀態。`stale` 是來源資料過期警示，需檢查中選會頁面時間與主機外連；不能把它改標為正常。目前尚未部署到公開網域，也沒有正式當選宣告來源。[Render 設定與回復程序](docs/deployment.md)已備妥；公開部署後仍須執行 production smoke、瀏覽器與來源核對，才可聲稱發布成功。
