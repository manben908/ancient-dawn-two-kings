# ⚔️ Ancient Dawn: Two Kings｜上古曙光 v0.6（中世紀典藏重製版）

一款融合 **中世紀皇家紋章美學（Illuminated Medieval War-Table）**、零滾動單屏響應式設計與 **Google Sheets + Google Apps Script 雲端戰績編年史** 的雙王戰術卡牌對戰網頁遊戲。

> **核心不變原則（Zero Gameplay Changes）**：本重製版 **100% 完整保留 `source_v06.html` 的所有核心規則與平衡數值**——包含 5 位主將血量／被動／專屬技能、6 大兵種數值與克制三角、全部 22 張魔法／專屬／特魔卡、20 張組牌規則（兵種 ≥ 10、魔法 ≤ 10）、困難模式五英雄專精卡組、2 大戰術殘局（`p1`／`p2`）、45 秒回合倒數、空牌結束戰敗規則、試玩福利開關，以及全部 **43/43 項內建回歸自測（`runSelfTests()`）**。

---

## ✨ 版本亮點

1. **中世紀羊皮紙、皇家戰桌、全套 41 項美術／配樂資產與主將專屬演出**
   - 採用 `Cinzel`（中世紀羅馬銘文字體）與 `Noto Serif TC`（典雅宋體／明體）排版，配搭深胡桃木／鍛鐵指揮欄、復古羊皮紙捲軸、古董金銅邊框、紅蠟封章行動鈕與奧術紫金法術卡面。
   - 完整整合 **39 張中世紀美術素材 + 2 首中世紀配樂（共 41 檔）**：
     - 戰桌背景 `bg.jpg`、透明去背雙冠徽章 `logo.png`、5 位主將肖像、6 大兵種立繪
     - **22/22 全法術卡插畫**（涵蓋全部標準、專屬與特魔法卡）
     - **4 枚透明去背中世紀卡牌類型迷你圖示**（兵種卡 `icon_unit.png`、魔法卡 `icon_spell.png`、專屬卡 `icon_exclusive.png`、特魔法卡 `icon_special_spell.png`），全面顯示於戰鬥手牌、場上兵種、組牌池、卡面檢視列與換牌／棄牌／牌堆抽屜。
   - **組牌室直接卡面說明與檢視列**：每張組牌池卡片直接顯示功能摘要，並配備即時懸停／點選檢視列（顯示完整能力、類型徽章、費用、攻血盾與單卡上限）。
   - **主將專屬技能與專屬卡過場特效（Cut-In VFX）**：無論**我方（`⚔️ 我方發動`）**或**敵方 AI（`🔥 敵方發動`）**發動 5 大主將專屬技能或施放 5 張主將專屬卡，皆自動觸發英雄主題色過場特寫、立繪演出與合成號角音效（點擊可略過，不阻擋操作，回歸自測時自動靜音）。
   - **雙軌中世紀背景音樂（BGM）與平滑淡入淡出**：
     - 主選單／主將選擇／組牌準備播放 *Moonlight in the Woods*（`assets/bgm_menu.mp3`）
     - 進入戰鬥自動交叉淡入淡出切換為 *The Conqueror's March*（`assets/bgm_battle.mp3`）
     - 頂欄皆設有快速音樂開關（`🎵`／`🔇`），設定彈窗內提供獨立 BGM 開關與音量滑桿（保存於 `localStorage`）。
   - 嚴格鎖定 `100dvh` 零捲動單屏戰場體驗，完整支援桌面（`1280×800`）與手機（`390×844`）。
2. **📜 戰績殿堂、跨裝置 3 組雲端卡組槽與 Google Sheet 後台（GAS v1.1.0）**
   - 登入騎士後可於 Google Sheet **`Decks`** 工作表跨裝置儲存、載入、覆蓋與刪除最多 **3 組自訂卡組（槽 1–3）**，並支援於組牌室與主選單一鍵載入；若後台尚為舊版 v1.0，會自動保存於本機並提示以「管理部署作業 → 建立新版本」無痛升級。
   - 主選單頂欄、戰鬥頂欄與賽後結算畫面皆可一鍵開啟 **「📜 戰績殿堂 / Google Sheet」**（含 **騎士登入與戰績**、**王國排行榜**、**Google Sheet 與後台設定** 三大分頁）。
   - **離線與雲端雙軌並行**：未連線時自動將騎士檔案、卡組槽、積分、勝率、連勝與最近 50 場戰績保存於瀏覽器 `localStorage`；連線後即以 CORS-safe 的 `text/plain;charset=utf-8` 同步至專屬 Google 試算表。
   - 內建 **「📋 複製試算表連結」**、**「📄 複製空白範本連結 (/copy)」**、**「📋 複製 Code.gs」**、**「🔌 測試連線」** 與 **「🔗 複製已連線分享連結（`?gas=...&sheet=...`）」**。

---

## 🎮 基本操作與玩法速覽

- **開局換牌**：標準模式開局可自選最多 2 張重抽；後手開局獲得 2 枚臨時行動點（`✦`）。
- **回合階段**：
  1. **補位階段（免費）**：若前線有空位，可將後線單位免費前移補位，或按「跳過補位」。
  2. **主行動階段**：消耗行動點（`⚡`）派出兵種、施放魔法、發動主將專屬技能（第 5 回合起）、使用軍需補給（2 費抽 1 張），並點選高亮敵方目標進行攻擊。
  3. **結束回合**：每回合限時 45 秒；手牌超過 7 張時需棄牌至 7 張；牌庫與手牌皆空且結束回合將判定戰敗。
- **兵種克制（±1 傷害）**：劍士 → 盾牌手 → 鐵錘騎士 → 劍士；白魔法士 ⇄ 黑魔導士（光暗雙向 +1）。
- **回歸自測**：點選右上角 **「⚙️ 設定」→「🧪 執行回歸自測（43項檢查）」**，可即時驗證全部 43 項遊戲邏輯。

---

## 📊 Google Sheet 與 Apps Script 雲端設定

已於 `manben908@gmail.com` 建立專屬私人試算表（內含 `Users` 與 `Matches` 工作表，**未對外公開**）：

- **直接開啟試算表（`AD_game`）**：`https://docs.google.com/spreadsheets/d/1WSwh1u-axkrhLKI9FVLa_mr78RvC_bkqAKEQKGTCHlM/edit`
- **建立空白副本（`/copy`）**：`https://docs.google.com/spreadsheets/d/1WSwh1u-axkrhLKI9FVLa_mr78RvC_bkqAKEQKGTCHlM/copy`
- **內建預設 GAS 後台網址**：已預先寫入 `index.html`，開啟網站即可自動連線同步戰績。

### 3 步驟完成連線
1. 開啟試算表 → 點選上方 **「擴充功能」→「Apps Script」**。
2. 貼入 [`gas/Code.gs`](./gas/Code.gs)（或在遊戲內「戰績殿堂 → Sheet 與後台」按 **「📋 複製 Code.gs」**）並儲存。
3. 點選 **「部署」→「新增部署作業」→「網頁應用程式」**（執行身分：`我`、誰可以存取：`所有人`），授權後將 `/exec` 網址貼回遊戲內的 **「後台連線網址」**，按 **「🔌 測試連線」** 與 **「💾 儲存設定」** 即可完成！

詳細部署與排錯說明請參閱 [`gas/SETUP.md`](./gas/SETUP.md)。

---

## 📁 專案檔案結構

```text
ancient-dawn-two-kings/
├── index.html          # 中世紀典藏重製版主程式（可直接開啟或部署至 GitHub Pages）
├── source_v06.html     # 原始 v0.6 基準版本（保留對照用，未修改）
├── README.md           # 本說明文件
├── assets/             # 中世紀油畫風美術資產（39 張圖像 + 2 首中世紀 BGM = 41 檔）
│   ├── bg.jpg          # 中世紀戰爭桌面背景
│   ├── logo.png        # 透明去背雙冠皇家紋章
│   ├── bgm_menu.mp3    # 主選單／組牌配樂（Moonlight in the Woods）
│   ├── bgm_battle.mp3  # 戰鬥配樂（The Conqueror's March）
│   ├── hero_*.jpg      # 5 位主將肖像（leo / glen / brown / eileen / vera）
│   ├── unit_*.jpg      # 6 大兵種立繪（sword / shield / white / hammer / black / acolyte）
│   ├── spell_*.jpg     # 22/22 全部魔法卡專屬插畫（標準／專屬／特魔法）
│   └── icon_*.png      # 4 枚透明卡牌類型迷你圖示（unit / spell / exclusive / special_spell）
└── gas/
    ├── Code.gs         # Google Apps Script 後台 v1.1.0（ping / login / recordMatch / leaderboard / userHistory / getDecks / saveDeck / deleteDeck）
    └── SETUP.md        # 完整繁體中文部署、升級新版本與排錯指南
```

---

## 🚀 本機執行或部署至 GitHub Pages

- **本機試玩**：於本資料夾啟動任意靜態伺服器（例如 `python3 -m http.server 8080`），在瀏覽器開啟 `http://127.0.0.1:8080/index.html`（直接雙擊開啟 `index.html` 亦可運作，內建 `Code.gs` 離線複製後備機制）。
- **GitHub Pages**：將 `index.html`、`assets/` 與 `gas/` 推送至倉庫並啟用 GitHub Pages 即可免建置上線，亦支援 `?gas=<你的GAS網址>&sheet=<試算表網址>` 一鍵分享預連線網址。

---

## 📜 關於與版權聲明

《上古曙光 Ancient Dawn: Two Kings》由 Ben Man 主導設計，並與 AI 協作開發；遊戲玩法、規則及數值由作者定版，美術素材及音樂由 AI 生成後經作者篩選及修訂。© 2026 Ben Man. All rights reserved.
