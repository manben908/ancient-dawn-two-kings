# Ancient Dawn: Two Kings｜Google Sheet 與 Apps Script 雲端戰績後台部署指南（v1.2.0）

本指南說明如何把《**Ancient Dawn: Two Kings｜上古曙光 v0.7**》連接到你的專屬 Google 試算表與 Google Apps Script（GAS）後台，實現免伺服器、零費用、跨裝置同步的玩家戰績、**三模式四分頁王國排行榜**、**3 組雲端自訂牌組**，以及**故事模式跨裝置自動存檔**。

---

## 一、Google 試算表連結

目前已綁定的正式試算表 **`AD_game`**（預設僅限你本人存取，**絕未公開分享**）：

- **直接開啟試算表**：  
  `https://docs.google.com/spreadsheets/d/1WSwh1u-axkrhLKI9FVLa_mr78RvC_bkqAKEQKGTCHlM/edit`
- **建立新副本範本連結（`/copy`）**：  
  `https://docs.google.com/spreadsheets/d/1WSwh1u-axkrhLKI9FVLa_mr78RvC_bkqAKEQKGTCHlM/copy`

試算表內含四個已格式化並凍結首列的工作表：
1. **`Users`**：記錄玩家資料、PIN 碼雜湊、總場次、勝／敗／平、勝率、常用主將、連勝紀錄與王國積分（起始 1000 分）。
2. **`Matches`**：記錄每一場對戰明細（`standard`／`story`／`puzzle`），v1.2.0 於尾端向下相容擴充 `score`（本場得分）、`myTurns`（己方回合數）、`stageInfo`（關卡／周目）三欄；舊紀錄留空時自動視為 `0`，完全保留既有歷史資料。
3. **`Decks`**（v1.1.0+）：記錄每位玩家最多 **3 組**雲端自訂牌組（`deckKey`, `userId`, `nickname`, `slot` 1–3, `name`, `heroId`, `cardsJson`, `updatedAt`），v1.2.0 支援 **塞拉 (`sera`)**、**灰燼箭手 (`ash_archer` 限 2 張)** 與 **雙王卡 (`white_king` / `black_king` 限 1 張且互斥)** 驗證。
4. **`StorySaves`**（v1.2.0 新增）：記錄每位玩家的故事模式跨裝置存檔（`userId`, `nickname`, `version`, `ngPlus`, `chapter`, `whitePts`, `blackPts`, `storyJson`, `updatedAt`），登入時自動回傳並還原進度，寫入時自動保留永久解鎖（`unlocks`）與通關結局（`endingsCleared`）。

> 💡 即使日後使用 `/copy` 建立全新副本，只要貼上同一份 `Code.gs`，系統也會自動偵測並建立所需的四個工作表與標題列。

---

## 二、首次部署：5 步驟建立 Google Apps Script 後台

### 步驟 1：開啟 Apps Script 編輯器
1. 開啟上方試算表連結（或你自行複製的試算表副本）。
2. 在上方選單點選 **「擴充功能」→「Apps Script」**。

### 步驟 2：貼上 `Code.gs`
1. 刪除編輯器中預設的 `function myFunction() {}` 內容。
2. 開啟本資料夾內的 `gas/Code.gs`（或在遊戲內「📜 戰績殿堂 → Google Sheet 與後台設定」點選 **「📋 複製 Code.gs」**），將完整程式碼貼入編輯器。
3. 按 `Cmd + S`（或點選上方磁碟片圖示）儲存專案，並可將專案命名為 `Ancient Dawn Chronicle GAS`。

### 步驟 3：部署為網頁應用程式（Web App）
1. 點選右上角藍色按鈕 **「部署」→「新增部署作業」**。
2. 點選左上角齒輪圖示 **「選取類型」→「網頁應用程式」**。
3. 依以下設定填寫：
   - **說明**：`v1.2.0 戰績、四分頁排行榜、雲端牌組與故事存檔後台`
   - **執行身分**：**`我`**（你的 Google 帳號）
   - **誰可以存取**：**`所有人`**（讓 GitHub Pages 或靜態網頁能呼叫 API；試算表本身仍維持私人權限，外部人員無法直接開啟試算表）
4. 點選 **「部署」**。

### 步驟 4：完成 Google 權限授權
1. 首次部署時會跳出權限視窗，點選 **「授權存取」**並選擇你的 Google 帳號。
2. 若畫面顯示「Google 尚未驗證這個應用程式」，點選左下角 **「進階」→「前往『Ancient Dawn Chronicle GAS』（不安全）」→「允許」**。

### 步驟 5：貼回遊戲並測試連線
1. 授權完成後，複製畫面上的 **「網頁應用程式網址」**（結尾為 `/exec`）。
2. 開啟遊戲《Ancient Dawn: Two Kings》，點選 **「📜 戰績殿堂 / Google Sheet」→「Google Sheet 與後台設定」**。
3. 貼入 `/exec` 網址並點選 **「🔌 測試連線」**：看到版本 **`1.2.0`** 與功能標記 **`decks_v1`, `story_v1`, `scores_v1`** 即代表成功！

---

## 三、從 v1.0 / v1.1 升級至 v1.2.0（保留原 `/exec` 網址，免重貼！）

若你先前已部署過舊版 `Code.gs`，想無痛升級至 **v1.2.0（支援故事跨裝置存檔、三模式四分頁計分、塞拉與雙王卡組驗證）** 且**完全不改變原本的 `/exec` 網址**：

1. 開啟 `AD_game` 試算表 → **「擴充功能」→「Apps Script」**。
2. 用最新版的 `gas/Code.gs`（或遊戲內「📋 複製 Code.gs」）完整覆蓋原有程式碼並按 `Cmd + S` 儲存。
3. 點選右上角 **「部署」→「管理部署作業」**。
4. 在現有的網頁應用程式部署右側點選 **鉛筆圖示（編輯）**。
5. 將「版本」下拉選單改為 **「建立新版本」**（說明可填 `v1.2.0 故事存檔與三模式計分`）。
6. 點選 **「部署」** → 完成！原有的 `/exec` 網址完全不變；在遊戲內按 **「🔌 測試連線」** 確認版本為 `1.2.0` 即可啟用全部 v0.7 雲端功能。

---

## 四、三模式計分與四分頁排行榜規則

- **王國總分 (`totalScore`)** = `一般對戰累積分 (standardScore) + 故事模式各章最佳分 (storyScore) + 戰術殘局每關最佳分 (puzzleScore)`
- **一般對戰 (`standard`，累積制)**：勝場基礎分（簡 `+15`／普 `+25`／難 `+40`）＋速勝 `max(0, 14 - myTurns) × 2`＋餘血 ≥ 一半 `+5`；戰敗 `0`。
- **故事模式 (`story`，每章歷史最佳分)**：Ch1–Ch5 基礎 `+20`＋`max(0, 12 - myTurns) × 2`；雙王 BOSS 基礎 `+100`＋`max(0, 16 - myTurns) × 3`＋未用道具每件 `+10`；二周目 `× 1.5`；雙結局全通另 **`+100`**。
- **戰術殘局 (`puzzle`，每關最佳分)**：首通 `+50`，完美解另 `+25`。
- **同分排序**：① 分數高 → ② 困難勝場多 → ③ 最短勝場回合數 → ④ 首次達成時間早。

---

## 五、常見排錯（Troubleshooting）

1. **測試連線失敗或顯示權限錯誤**：
   - 請確認「誰可以存取」已選為 **「所有人」**，且貼入的是結尾為 **`/exec`** 的正式部署網址（不可使用 `/dev` 測試網址）。
2. **更新 `Code.gs` 後仍顯示舊版本或 `UNKNOWN_ACTION`**：
   - 請透過 **「部署 → 管理部署作業 → 編輯 → 建立新版本 → 部署」** 發布新版本（僅按儲存不會更新線上的 `/exec` 端點）。
3. **CORS 錯誤**：
   - 本後台已支援 `Content-Type: text/plain;charset=utf-8` 的 POST JSON 請求，避開瀏覽器 CORS preflight。
4. **忘記 PIN 碼**：
   - 擁有試算表權限的管理員（你本人）只需開啟 `Users` 工作表，清空該玩家那一列的 `pinHash` 欄位即可解除 PIN 鎖定。
