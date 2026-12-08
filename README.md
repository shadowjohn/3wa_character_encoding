# 3wa_character_encoding

![3wa Character Encoding](snapshot/3wa-character-encoding-icon.png)

給 Brave／Chrome 的本機網頁編碼切換器。

作者：阿寶 (dots)

點子：羽山

## 安裝

1. 開啟 `brave://extensions` 或 `chrome://extensions`，打開「開發人員模式」。
2. 點「載入未封裝項目」，選專案裡的 `extension` 目錄。
3. 在舊網頁空白處或選取文字時按右鍵，選「3wa 網頁編碼 → Big5（繁體中文）」等選項。首次使用該站時，由瀏覽器詢問網站存取權；同意後會重載分頁。想取消就選「還原網站預設」。

## 權限與限制

- 安裝時不授予任何站台固定存取權。可選的 HTTP／HTTPS 站台權限在你選編碼後才要求；瀏覽器會記住你同意過的權限，可在擴充功能詳細資料的網站存取設定取消。
- 改寫規則只套用到目前分頁、當前來源（協定、主機、連接埠），關閉分頁或重開瀏覽器就消失。不同分頁各自選擇。
- 不注入程式、不讀網頁內文或 Cookie、不傳資料；只由瀏覽器改寫符合條件的主頁面 GET 回應標頭：`text/html` 或 `text/plain` 的 `Content-Type`，附件不改。選擇後會重載，正在填表時不要使用。
- 不處理本機檔、PDF、iframe、下載、已轉壞的文字。網站若有 UTF-8 BOM 或由 Service Worker 直接提供回應，不一定能用改標頭的方式覆蓋。
- 需要支援 Manifest V3 與回應標頭比對的 Chromium 129 以上。Firefox 未列入第一版。

- 直接開啟 `.js`／`.mjs` 時，僅將該分頁選到的確切網址（含查詢字串）以純文字顯示，頁面引用的 JavaScript 不會更動。若網站本來就用正確編碼，再選同一個編碼時畫面不會有變化。

- 右鍵選單以 ✔ 標出目前分頁的選項；未指定時標示「還原網站預設」。
- 直接開啟 JSON、CSV、XML、CSS、JavaScript 或其他伺服器標示的文字回應時，可用選定的編碼作純文字檢視；精確到目前分頁與網址，不改頁面載入的資源，也不改附件、串流或二進位檔。

如果 Brave 把 CSV 等文字檔直接下載，點工具列的外掛圖示，選擇或拖入本機檔案，再切換編碼即可（上限 8 MiB）。檔案只在本機分頁處理。

## 驗證

```powershell
node --test
node scripts/smoke-brave.mjs
```

技術參考：[Chrome declarativeNetRequest](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest/)。
