# Ancient Dawn: Two Kings｜Google Sheet 與 Apps Script 雲端戰績後台部署指南

本指南說明如何把《**Ancient Dawn: Two Kings｜上古曙光**》連接到你的專屬 Google 試算表與 Google Apps Script（GAS）後台，實現免伺服器、零費用、跨裝置同步的玩家戰績與王國排行榜。

---

## 一、Google 試算表連結

已於你的 Google 帳號（`manben908@gmail.com`）中建立完成以下專屬試算表（預設僅限你本人存取，**絕未公開分享**）：

- **直接開啟試算表**：  
  `https://docs.google.com/spreadsheets/d/1CyIr5bh-63mvEhmyHvaKYb5iKDdd2thsMTdWKdEMUZI/edit`
- **建立新副本範本連結（`/copy`）**：  
  `https://docs.google.com/spreadsheets/d/1CyIr5bh-63mvEhmyHvaKYb5iKDdd2thsMTdWKdEMUZI/copy`

試算表內含兩個已格式化並凍結首列的工作表：
1. **`Users`**：記錄玩家資料、PIN 碼雜湊、總場次、勝／敗／平、勝率、常用主將、連勝紀錄與王國積分（起始 1000 分）。
2. **`Matches`**：記錄每一場對戰明細（對戰 ID、時間、模式、AI 難度、雙方主將、勝負、回合數、雙方剩餘血量、先後手、牌組名稱與積分變動）。

> 💡 即使日後使用 `/copy` 建立全新副本，只要貼上同一份 `Code.gs`，系統也會自動偵測並建立所需的 `Users` 與 `Matches` 工作表與標題列。

---

## 二、5 步驟部署 Google Apps Script 後台

### 步驟 1：開啟 Apps Script 編輯器
1. 開啟上方試算表連結（或你自行複製的試算表副本）。
2. 在上方選單點選 **「擴充功能」→「Apps Script」**。

### 步驟 2：貼上 `Code.gs`
1. 刪除編輯器中預設的 `function myFunction() {}` 內容。
2. 開啟本資料夾內的 `gas/Code.gs`（或在遊戲內「📜 戰績殿堂 → Google Sheet 與後台設定」點選 **「📋 複製 Code.gs」**），將完整程式碼貼入編輯器。
3. 按 `Cmd + S`（或點選上方磁碟片圖示）儲存專案，並可將專案命名為 `Ancient Dawn Chronicle GAS`。

> ℹ️ 若你是使用**自行複製的新試算表**，由於腳本已綁定在試算表內（`getActiveSpreadsheet()` 優先運作），無需修改 `SPREADSHEET_ID` 即可直接運作；若想以獨立專案部署，才需更新檔案最上方的 `SPREADSHEET_ID`。

### 步驟 3：部署為網頁應用程式（Web App）
1. 點選右上角藍色按鈕 **「部署」→「新增部署作業」**。
2. 點選左上角齒輪圖示 **「選取類型」→「網頁應用程式」**。
3. 依以下設定填寫：
   - **說明**：`v1.0 戰績與排行榜後台`（可自訂）
   - **執行身分**：**`我`**（你的 Google 帳號）
   - **誰可以存取**：**`所有人`**（讓 GitHub Pages 或靜態網頁能呼叫 API；試算表本身仍維持私人權限，外部人員無法直接開啟試算表）
4. 點選 **「部署」**。

### 步驟 4：完成 Google 權限授權
1. 首次部署時會跳出權限視窗，點選 **「授權存取」**並選擇你的 Google 帳號。
2. 若畫面顯示「Google 尚未驗證這個應用程式」，點選左下角 **「進階」→「前往『Ancient Dawn Chronicle GAS』（不安全）」→「允許」**（這是自建個人腳本的正常提示）。

### 步驟 5：貼回遊戲並測試連線
1. 授權完成後，複製畫面上的 **「網頁應用程式網址」**（格式為 `https://script.google.com/macros/s/XXXX.../exec`）。
2. 開啟遊戲《Ancient Dawn: Two Kings》，點選 **「📜 戰績殿堂 / Google Sheet」→「Google Sheet 與後台設定」**。
3. 將 `/exec` 網址貼入 **「後台連線網址（GAS Web App URL）」**，依序點選：
   - **「🔌 測試連線」**：看到綠色成功訊息與試算表名稱即代表連線成功！
   - **「💾 儲存設定」**：將設定儲存在瀏覽器本機。
   - （選用）點選 **「🔗 複製已連線分享連結」**：可產生附帶 `?gas=...&sheet=...` 的一鍵連線網址，分享給朋友或學生時無需再手動貼上設定。

---

## 三、積分計算規則（標準模式 `standard`）

所有新騎士起始積分皆為 **`1000`**（最低保底 `100`）：

| AI 難度 | 勝利 | 戰敗 | 平手 |
| :--- | :---: | :---: | :---: |
| **簡單 (`easy`)** | `+15` | `-10` | `+5` |
| **普通 (`normal`)** | `+25` | `-15` | `+5` |
| **困難 (`hard`)** | `+40` | `-15` | `+5` |

> 殘局模式（`puzzle`）亦會完整寫入 `Matches` 紀錄，但積分變動為 `0`，避免重複刷殘局影響排行榜公平性。

---

## 四、常見排錯（Troubleshooting）

1. **測試連線失敗或顯示權限錯誤**：
   - 請確認「誰可以存取」已選為 **「所有人」**，且貼入的是結尾為 **`/exec`** 的正式部署網址（不可使用 `/dev` 測試網址）。
2. **修改 `Code.gs` 後沒有生效**：
   - 修改程式碼後，必須點選 **「部署」→「管理部署作業」→ 鉛筆圖示 → 版本選「建立新版本」→「部署」**，新版程式才會上線（網址不變）。
3. **CORS 錯誤**：
   - 本後台已支援 `Content-Type: text/plain;charset=utf-8` 的 POST JSON 請求，瀏覽器不會觸發 CORS preflight；前端呼叫時請勿設定 `application/json` 標頭。
4. **忘記 PIN 碼**：
   - 擁有試算表權限的管理員（你本人）只需開啟 `Users` 工作表，清空該玩家那一列的 `pinHash` 欄位即可解除 PIN 鎖定。
