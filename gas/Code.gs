/**
 * Ancient Dawn: Two Kings｜上古曙光 v0.7.1
 * Google Apps Script Cloud Chronicle Backend (Code.gs) v1.2.1
 *
 * 綁定試算表：AD_game（若於副本中執行則自動使用當前綁定的試算表）
 * 預設後備試算表 ID：1WSwh1u-axkrhLKI9FVLa_mr78RvC_bkqAKEQKGTCHlM
 *
 * 支援端點（GET / POST，POST 建議使用 Content-Type: text/plain;charset=utf-8 以避開 CORS preflight）：
 *   - action = "ping"          : 檢查後台連線、版本（1.2.1）、功能標記（decks_v1, story_v1, scores_v1）與統計數
 *   - action = "login"         : 騎士／旅人登入或建立帳號（選填 PIN 碼 SHA-256 保護），同步回傳雲端牌組與故事存檔
 *   - action = "recordMatch"   : 寫入三模式（standard / story / puzzle）對戰紀錄與計分，更新玩家統計與積分（ScriptLock）
 *   - action = "leaderboard"   : 取得四分頁王國排行榜（overall / standard / story / puzzle）與最新 20 場對戰紀錄
 *   - action = "userHistory"   : 取得指定玩家的最新戰績、分項總分與個人對戰歷史
 *   - action = "getDecks"      : 取得指定玩家的雲端自訂牌組（最多 3 組，按 slot 1..3 排序）
 *   - action = "saveDeck"      : 儲存或覆寫指定槽位（1..3）的 20 張合法牌組（支援灰燼箭手限2、雙王互斥 KING_CONFLICT、v0.7.1 隱密新法術）
 *   - action = "deleteDeck"    : 刪除指定槽位（1..3）的雲端牌組（ScriptLock）
 *   - action = "getStorySave"  : 取得指定玩家的故事模式雲端存檔（PIN 驗證）
 *   - action = "saveStorySave" : 儲存指定玩家的故事模式雲端存檔（自動保留永久解鎖 unlocks 與結局 endingsCleared，ScriptLock）
 */

const SPREADSHEET_ID = "1WSwh1u-axkrhLKI9FVLa_mr78RvC_bkqAKEQKGTCHlM";
const SERVICE_NAME = "Ancient Dawn Chronicle GAS";
const VERSION = "1.2.4";
const API_VERSION = VERSION;
const FEATURES = ["decks_v1", "story_v1", "scores_v1", "feedback_v1", "visits_v1"];

const USERS_SHEET_NAME = "Users";
const MATCHES_SHEET_NAME = "Matches";
const DECKS_SHEET_NAME = "Decks";
const STORY_SAVES_SHEET_NAME = "StorySaves";
const FEEDBACK_SHEET_NAME = "Feedback";
const VISITS_SHEET_NAME = "Visits";

const USERS_HEADERS = [
  "userId",
  "nickname",
  "pinHash",
  "createdAt",
  "lastLogin",
  "totalGames",
  "wins",
  "losses",
  "draws",
  "winRate",
  "favHero",
  "currentStreak",
  "bestStreak",
  "rating"
];

const MATCHES_HEADERS = [
  "matchId",
  "timestamp",
  "userId",
  "nickname",
  "mode",
  "difficulty",
  "playerHero",
  "aiHero",
  "result",
  "turns",
  "playerHp",
  "aiHp",
  "firstPlayer",
  "deckName",
  "ratingDelta",
  "score",
  "myTurns",
  "stageInfo"
];

const DECKS_HEADERS = [
  "deckKey",
  "userId",
  "nickname",
  "slot",
  "name",
  "heroId",
  "cardsJson",
  "updatedAt"
];

const STORY_SAVES_HEADERS = [
  "userId",
  "nickname",
  "version",
  "ngPlus",
  "chapter",
  "whitePts",
  "blackPts",
  "storyJson",
  "updatedAt"
];

const FEEDBACK_HEADERS = [
  "timestamp",
  "nickname",
  "message",
  "screen",
  "version",
  "userAgent"
];

const VISITS_HEADERS = [
  "timestamp",
  "dateHK",
  "visitorId",
  "device",
  "screenSize",
  "referrer",
  "version",
  "userAgent"
];

const VALID_HEROES = [
  "leo",
  "glen",
  "brown",
  "eileen",
  "vera",
  "sera",
  "traveler",
  "boss_black_king",
  "boss_white_king"
];

const HERO_MAX_HP = {
  leo: 7,
  glen: 7,
  brown: 10,
  eileen: 7,
  vera: 6,
  sera: 8,
  traveler: 8,
  boss_black_king: 10,
  boss_white_king: 12
};

const VALID_DIFFICULTIES = ["easy", "normal", "hard"];
const VALID_MODES = ["standard", "story", "puzzle"];
const VALID_RESULTS = ["win", "loss", "draw"];

const UNIT_IDS = ["sword", "shield", "white", "hammer", "black", "ash_archer"];
const UNIT_MAX_COPIES = {
  ash_archer: 2
};
const SPELL_IDS = [
  "bless", "heal", "guard", "fireball", "charge", "retreat",
  "swap", "purify", "trap", "revive", "prayer", "roar",
  "shield_to_atk", "judgment_bell", "class_change",
  "last_stand", "underdog", "death_ward",
  "white_king", "black_king",
  "shadow_smoke", "otherworld_ward", "nameless_veil",
  "chain_lightning"
];
const SINGLE_COPY_SPELLS = [
  "judgment_bell",
  "last_stand",
  "death_ward",
  "white_king",
  "black_king",
  "otherworld_ward",
  "nameless_veil",
  "chain_lightning"
];
const MAX_DECK_SLOTS = 3;
const DUAL_ENDING_BONUS = 100;
const MAX_STORY_JSON_LENGTH = 32000;

const STARTING_RATING = 1000;
const RATING_FLOOR = 100;
const PIN_SALT_PREFIX = "ADTK_PIN_V1:";

const RATING_TABLE = {
  easy:   { win: 15, loss: -10, draw: 5 },
  normal: { win: 25, loss: -15, draw: 5 },
  hard:   { win: 40, loss: -15, draw: 5 }
};

/**
 * 處理 HTTP GET 請求（預設 action=ping，便於直接在瀏覽器開啟 /exec 測試）
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) ? Object.assign({}, e.parameter) : {};
    if (!params.action) {
      params.action = "ping";
    }
    return handleRequest_(params);
  } catch (err) {
    return errorResponse_(err);
  }
}

/**
 * 處理 HTTP POST 請求（相容 text/plain;charset=utf-8 與 application/json，避開瀏覽器 CORS preflight）
 */
function doPost(e) {
  try {
    const params = parsePostPayload_(e);
    return handleRequest_(params);
  } catch (err) {
    return errorResponse_(err);
  }
}

/**
 * 統一路由分派器
 */
function handleRequest_(params) {
  const action = String(params.action || "").trim();

  switch (action) {
    case "ping":
      return jsonOutput_(handlePing_());
    case "login":
      return jsonOutput_(handleLogin_(params));
    case "recordMatch":
      return jsonOutput_(handleRecordMatch_(params));
    case "leaderboard":
      return jsonOutput_(handleLeaderboard_(params));
    case "userHistory":
      return jsonOutput_(handleUserHistory_(params));
    case "getDecks":
      return jsonOutput_(handleGetDecks_(params));
    case "saveDeck":
      return jsonOutput_(handleSaveDeck_(params));
    case "deleteDeck":
      return jsonOutput_(handleDeleteDeck_(params));
    case "getStorySave":
      return jsonOutput_(handleGetStorySave_(params));
    case "saveStorySave":
      return jsonOutput_(handleSaveStorySave_(params));
    case "submitFeedback":
      return jsonOutput_(handleSubmitFeedback_(params));
    case "recordVisit":
      return jsonOutput_(handleRecordVisit_(params));
    default:
      throw createError_("UNKNOWN_ACTION", "不支援的 action：" + (action || "(空白)"));
  }
}

/**
 * 解析 POST 內容，支援 JSON 字串（text/plain 或 application/json）與 URL query 參數合併
 */
function parsePostPayload_(e) {
  const merged = (e && e.parameter) ? Object.assign({}, e.parameter) : {};

  if (e && e.postData && typeof e.postData.contents === "string") {
    const raw = e.postData.contents.trim();
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          Object.keys(parsed).forEach(function (key) {
            merged[key] = parsed[key];
          });
        }
      } catch (parseErr) {
        if (!merged.action) {
          throw createError_("INVALID_JSON", "POST 內容必須為有效的 JSON 格式。");
        }
      }
    }
  }

  return merged;
}

/**
 * 取得目標試算表：優先使用容器綁定試算表，若獨立部署則回退至 SPREADSHEET_ID
 */
function getSpreadsheet_() {
  let ss = null;
  try {
    ss = SpreadsheetApp.getActiveSpreadsheet();
  } catch (err) {
    ss = null;
  }

  if (!ss && SPREADSHEET_ID) {
    ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  }

  if (!ss) {
    throw createError_("SPREADSHEET_NOT_FOUND", "無法開啟 Google 試算表，請確認已綁定試算表或設定正確的 SPREADSHEET_ID。");
  }

  return ss;
}

/**
 * 確保 Users、Matches、Decks 與 StorySaves 工作表與標題列存在（向下相容補齊 Matches 尾端新欄位）
 */
function ensureSheets_(ss) {
  const usersSheet = ensureSingleSheet_(ss, USERS_SHEET_NAME, USERS_HEADERS, [
    140, 150, 130, 175, 175, 95, 75, 75, 75, 90, 105, 110, 105, 90
  ]);
  const matchesSheet = ensureSingleSheet_(ss, MATCHES_SHEET_NAME, MATCHES_HEADERS, [
    160, 175, 140, 145, 95, 95, 105, 105, 85, 75, 85, 85, 100, 165, 100, 95, 95, 160
  ]);
  const decksSheet = ensureSingleSheet_(ss, DECKS_SHEET_NAME, DECKS_HEADERS, [
    165, 140, 150, 70, 190, 100, 420, 175
  ]);
  const storySavesSheet = ensureSingleSheet_(ss, STORY_SAVES_SHEET_NAME, STORY_SAVES_HEADERS, [
    140, 150, 75, 80, 85, 85, 85, 460, 175
  ]);

  return {
    usersSheet: usersSheet,
    matchesSheet: matchesSheet,
    decksSheet: decksSheet,
    storySavesSheet: storySavesSheet
  };
}

function ensureSingleSheet_(ss, sheetName, headers, colWidths) {
  let sheet = ss.getSheetByName(sheetName);
  let newlyInitialized = false;

  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    newlyInitialized = true;
  }

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    newlyInitialized = true;
  } else {
    // 檢查尾端是否有新增的向下相容欄位（例如 Matches 補齊 score / myTurns / stageInfo）
    const existingRow = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
    let firstMissingIdx = -1;
    for (let i = 0; i < headers.length; i++) {
      if (!String(existingRow[i] || "").trim()) {
        firstMissingIdx = i;
        break;
      }
    }
    if (firstMissingIdx !== -1) {
      const missingCount = headers.length - firstMissingIdx;
      const tailHeaders = headers.slice(firstMissingIdx);
      const tailRange = sheet.getRange(1, firstMissingIdx + 1, 1, missingCount);
      tailRange.setValues([tailHeaders]);
      styleHeaderRange_(tailRange);
      if (Array.isArray(colWidths)) {
        for (let c = firstMissingIdx; c < colWidths.length && c < headers.length; c++) {
          sheet.setColumnWidth(c + 1, colWidths[c]);
        }
      }
    }
  }

  if (newlyInitialized) {
    const headerRange = sheet.getRange(1, 1, 1, headers.length);
    styleHeaderRange_(headerRange);
    sheet.setFrozenRows(1);

    if (Array.isArray(colWidths)) {
      for (let i = 0; i < colWidths.length && i < headers.length; i++) {
        sheet.setColumnWidth(i + 1, colWidths[i]);
      }
    }
  }

  return sheet;
}

function styleHeaderRange_(range) {
  range
    .setFontWeight("bold")
    .setHorizontalAlignment("center")
    .setVerticalAlignment("middle")
    .setBackground("#4A1822")
    .setFontColor("#F6DF9B")
    .setWrap(true);
}

/**
 * 手動初始化函式：可在 Apps Script 編輯器中直接執行一次以觸發授權並檢查四個工作表結構
 */
function setupSheets() {
  const ss = getSpreadsheet_();
  ensureSheets_(ss);
  return {
    ok: true,
    version: VERSION,
    features: FEATURES.slice(),
    sheetId: ss.getId(),
    sheetName: ss.getName(),
    sheetUrl: buildSheetUrls_(ss).sheetUrl
  };
}

/**
 * action = "ping"
 */
function handlePing_() {
  const ss = getSpreadsheet_();
  const sheets = ensureSheets_(ss);
  const urls = buildSheetUrls_(ss);

  return {
    ok: true,
    service: SERVICE_NAME,
    version: VERSION,
    features: FEATURES.slice(),
    sheetId: ss.getId(),
    sheetName: ss.getName(),
    sheetUrl: urls.sheetUrl,
    copyUrl: urls.copyUrl,
    userCount: Math.max(0, sheets.usersSheet.getLastRow() - 1),
    matchCount: Math.max(0, sheets.matchesSheet.getLastRow() - 1),
    deckCount: Math.max(0, sheets.decksSheet.getLastRow() - 1),
    storySaveCount: Math.max(0, sheets.storySavesSheet.getLastRow() - 1),
    serverTime: new Date().toISOString()
  };
}

/**
 * action = "login"
 * 參數：nickname (必填，1-20字元), pin (選填，最多20字元)
 * 回傳包含使用者的雲端牌組清單 decks（最多 3 組）與故事存檔 storySave（object 或 null）
 */
function handleLogin_(params) {
  const nickname = sanitizeNickname_(params.nickname);
  const pin = sanitizePin_(params.pin);

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const ss = getSpreadsheet_();
    const sheets = ensureSheets_(ss);
    const users = readAllUsers_(sheets.usersSheet);
    const existing = findUserByNickname_(users, nickname);
    const nowIso = new Date().toISOString();

    if (existing) {
      verifyUserPin_(existing, pin, "此騎士名稱已設定 PIN 碼，請輸入 PIN 碼登入。", "PIN 碼不正確，請重新確認。");

      existing.lastLogin = nowIso;
      sheets.usersSheet.getRange(existing.rowIndex, 5).setValue(nowIso);

      const allMatches = readAllMatches_(sheets.matchesSheet);
      const storySaveMap = buildStorySaveMap_(readAllStorySaves_(sheets.storySavesSheet));
      const board = buildLeaderboardBoards_(users, allMatches, storySaveMap);
      const rank = findRankInBoard_(board.overall, existing.userId);
      const decks = getUserDecks_(sheets.decksSheet, existing.userId);
      const saveRow = storySaveMap[existing.userId] || null;

      return {
        ok: true,
        isNew: false,
        user: serializeUser_(existing),
        rank: rank,
        maxSlots: MAX_DECK_SLOTS,
        decks: decks,
        storySave: saveRow ? saveRow.storySave : null
      };
    }

    const newUser = {
      rowIndex: sheets.usersSheet.getLastRow() + 1,
      userId: generateUserId_(),
      nickname: nickname,
      pinHash: pin ? hashPin_(pin) : "",
      createdAt: nowIso,
      lastLogin: nowIso,
      totalGames: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      winRate: 0,
      favHero: "",
      currentStreak: 0,
      bestStreak: 0,
      rating: STARTING_RATING
    };

    sheets.usersSheet.appendRow(userToRow_(newUser));
    users.push(newUser);

    const allMatches = readAllMatches_(sheets.matchesSheet);
    const storySaveMap = buildStorySaveMap_(readAllStorySaves_(sheets.storySavesSheet));
    const board = buildLeaderboardBoards_(users, allMatches, storySaveMap);
    const rank = findRankInBoard_(board.overall, newUser.userId);

    return {
      ok: true,
      isNew: true,
      user: serializeUser_(newUser),
      rank: rank,
      maxSlots: MAX_DECK_SLOTS,
      decks: [],
      storySave: null
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * action = "recordMatch"
 * 支援三模式（standard / story / puzzle）並依 Section 10 公式計算本場得分與四分頁積分
 */
function handleRecordMatch_(params) {
  const userIdParam = String(params.userId || "").trim();
  const rawNickname = params.nickname != null ? String(params.nickname).trim() : "";
  const pin = sanitizePin_(params.pin);

  if (!userIdParam && !rawNickname) {
    throw createError_("MISSING_USER", "必須提供 userId 或 nickname 才能記錄對戰。");
  }

  const mode = normalizeMode_(params.mode);
  const difficulty = normalizeDifficulty_(params.difficulty);
  const playerHero = normalizeHero_(params.playerHero, "playerHero");
  const aiHero = normalizeHero_(params.aiHero, "aiHero");
  const result = normalizeResult_(params.result);
  const turns = Math.max(0, Math.floor(toNumber_(params.turns, 0)));
  const myTurns = (params.myTurns !== undefined && params.myTurns !== null && String(params.myTurns).trim() !== "")
    ? Math.max(0, Math.floor(toNumber_(params.myTurns, 0)))
    : turns;
  const playerHp = Math.floor(toNumber_(params.playerHp, 0));
  const aiHp = Math.floor(toNumber_(params.aiHp, 0));
  const playerMaxHp = toNumber_(params.maxHp !== undefined ? params.maxHp : params.playerMaxHp, 0);
  const firstPlayer = normalizeFirstPlayer_(params.firstPlayer);
  const deckName = sanitizeDeckName_(params.deckName);

  const chapter = params.chapter !== undefined && params.chapter !== null && String(params.chapter).trim() !== ""
    ? Math.floor(toNumber_(params.chapter, 0))
    : 0;
  const isBoss = toBoolean_(params.isBoss) ||
    aiHero === "boss_black_king" ||
    aiHero === "boss_white_king" ||
    /^boss_/i.test(String(params.stageInfo || "").trim());
  const ngPlus = toBoolean_(params.ngPlus);
  const unusedItems = Math.max(0, Math.floor(toNumber_(params.unusedItems, 0)));
  const isPerfect = toBoolean_(params.isPerfect);
  const endingsClearedParam = normalizeEndingsArray_(params.endingsCleared);
  const stageInfo = buildStageInfo_(params, mode, aiHero, chapter, isBoss, ngPlus, endingsClearedParam);

  const score = calcMatchScore_({
    mode: mode,
    result: result,
    difficulty: difficulty,
    myTurns: myTurns,
    hp: playerHp,
    maxHp: playerMaxHp > 0 ? playerMaxHp : (HERO_MAX_HP[playerHero] || 7),
    chapter: chapter,
    isBoss: isBoss,
    ngPlus: ngPlus,
    unusedItems: unusedItems,
    isPerfect: isPerfect,
    playerHero: playerHero
  });

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const ss = getSpreadsheet_();
    const sheets = ensureSheets_(ss);
    const users = readAllUsers_(sheets.usersSheet);
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();

    const user = resolveAuthenticatedUser_(
      sheets.usersSheet,
      users,
      userIdParam,
      rawNickname,
      pin,
      true,
      nowIso
    );

    const ratingDelta = calculateRatingDelta_(mode, difficulty, result);
    const matchId = generateMatchId_(nowDate);

    const matchRecord = {
      matchId: matchId,
      timestamp: nowIso,
      userId: user.userId,
      nickname: user.nickname,
      mode: mode,
      difficulty: difficulty,
      playerHero: playerHero,
      aiHero: aiHero,
      result: result,
      turns: turns,
      playerHp: playerHp,
      aiHp: aiHp,
      firstPlayer: firstPlayer,
      deckName: deckName,
      ratingDelta: ratingDelta,
      score: score,
      myTurns: myTurns,
      stageInfo: stageInfo
    };

    sheets.matchesSheet.appendRow(matchToRow_(matchRecord));

    // 重新計算常用主將（含本場對戰）
    const favHero = computeFavoriteHero_(sheets.matchesSheet, user.userId, playerHero);

    // 更新玩家累計戰績
    user.lastLogin = nowIso;
    user.totalGames += 1;
    if (result === "win") {
      user.wins += 1;
      user.currentStreak += 1;
      if (user.currentStreak > user.bestStreak) {
        user.bestStreak = user.currentStreak;
      }
    } else if (result === "loss") {
      user.losses += 1;
      user.currentStreak = 0;
    } else {
      user.draws += 1;
    }

    user.winRate = user.totalGames > 0
      ? Math.round((user.wins / user.totalGames) * 1000) / 10
      : 0;
    user.favHero = favHero;
    user.rating = Math.max(RATING_FLOOR, user.rating + ratingDelta);

    sheets.usersSheet
      .getRange(user.rowIndex, 1, 1, USERS_HEADERS.length)
      .setValues([userToRow_(user)]);

    const allMatches = readAllMatches_(sheets.matchesSheet);
    const storySaveMap = buildStorySaveMap_(readAllStorySaves_(sheets.storySavesSheet));
    const board = buildLeaderboardBoards_(users, allMatches, storySaveMap);
    const rank = findRankInBoard_(board.overall, user.userId);
    const playerEntry = findEntryInBoard_(board.overall, user.userId);

    return {
      ok: true,
      matchId: matchId,
      score: score,
      ratingDelta: ratingDelta,
      dualEndingBonus: playerEntry ? (playerEntry.dualEndingBonus || 0) : 0,
      scores: playerEntry ? {
        totalScore: playerEntry.totalScore,
        standardScore: playerEntry.standardScore,
        storyScore: playerEntry.storyScore,
        puzzleScore: playerEntry.puzzleScore
      } : {
        totalScore: score,
        standardScore: mode === "standard" ? score : 0,
        storyScore: mode === "story" ? score : 0,
        puzzleScore: mode === "puzzle" ? score : 0
      },
      match: matchRecord,
      user: serializeUser_(user),
      rank: rank
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * action = "leaderboard"
 * 參數：limit (選填，預設 50，上限 200), userId / nickname (選填，附帶回傳該玩家最新 20 場)
 * 回傳四分頁排行榜：tabs: { overall, standard, story, puzzle } 與向後相容的 players（等於 overall）
 */
function handleLeaderboard_(params) {
  const limit = clampInt_(toNumber_(params.limit, 50), 1, 200);
  const ss = getSpreadsheet_();
  const sheets = ensureSheets_(ss);
  const urls = buildSheetUrls_(ss);

  const users = readAllUsers_(sheets.usersSheet);
  const allMatches = readAllMatches_(sheets.matchesSheet);
  const storySaveMap = buildStorySaveMap_(readAllStorySaves_(sheets.storySavesSheet));

  const boards = buildLeaderboardBoards_(users, allMatches, storySaveMap);

  const overallSlice = boards.overall.slice(0, limit);
  const standardSlice = boards.standard.slice(0, limit);
  const storySlice = boards.story.slice(0, limit);
  const puzzleSlice = boards.puzzle.slice(0, limit);

  const recentMatches = allMatches.slice(-20).reverse();

  const res = {
    ok: true,
    players: overallSlice,
    tabs: {
      overall: overallSlice,
      standard: standardSlice,
      story: storySlice,
      puzzle: puzzleSlice
    },
    recentMatches: recentMatches,
    totalPlayers: users.length,
    totalMatches: allMatches.length,
    sheetUrl: urls.sheetUrl,
    copyUrl: urls.copyUrl,
    updatedAt: new Date().toISOString()
  };

  const filterUid = String(params.userId || "").trim();
  const filterNick = String(params.nickname || "").trim().toLowerCase();
  if (filterUid || filterNick) {
    res.userMatches = allMatches
      .filter(function (m) {
        if (filterUid && m.userId === filterUid) return true;
        if (filterNick && String(m.nickname).trim().toLowerCase() === filterNick) return true;
        return false;
      })
      .slice(-20)
      .reverse();
  }

  return res;
}

/**
 * action = "userHistory"
 * 參數：userId 或 nickname, limit (選填，預設 20，上限 100)
 */
function handleUserHistory_(params) {
  const userIdParam = String(params.userId || "").trim();
  const rawNickname = String(params.nickname || "").trim();
  const limit = clampInt_(toNumber_(params.limit, 20), 1, 100);

  if (!userIdParam && !rawNickname) {
    throw createError_("MISSING_USER", "請提供 userId 或 nickname。");
  }

  const ss = getSpreadsheet_();
  const sheets = ensureSheets_(ss);
  const users = readAllUsers_(sheets.usersSheet);

  let user = userIdParam ? findUserById_(users, userIdParam) : null;
  if (!user && rawNickname) {
    user = findUserByNickname_(users, rawNickname);
  }
  if (!user) {
    throw createError_("USER_NOT_FOUND", "找不到對應的玩家資料。");
  }

  const allMatches = readAllMatches_(sheets.matchesSheet);
  const storySaveMap = buildStorySaveMap_(readAllStorySaves_(sheets.storySavesSheet));
  const boards = buildLeaderboardBoards_(users, allMatches, storySaveMap);
  const entry = findEntryInBoard_(boards.overall, user.userId);

  const userMatches = allMatches
    .filter(function (m) {
      return m.userId === user.userId;
    })
    .slice(-limit)
    .reverse();

  return {
    ok: true,
    user: serializeUser_(user),
    rank: findRankInBoard_(boards.overall, user.userId),
    scores: entry ? {
      totalScore: entry.totalScore,
      standardScore: entry.standardScore,
      storyScore: entry.storyScore,
      puzzleScore: entry.puzzleScore,
      hardWins: entry.hardWins,
      bestTurns: entry.bestTurns,
      dualEndingBonus: entry.dualEndingBonus || 0
    } : null,
    matches: userMatches
  };
}

/**
 * action = "getDecks"
 * 參數：userId 或 nickname, pin (若帳號設有 PIN 則必填)
 */
function handleGetDecks_(params) {
  const userIdParam = String(params.userId || "").trim();
  const rawNickname = params.nickname != null ? String(params.nickname).trim() : "";
  const pin = sanitizePin_(params.pin);

  if (!userIdParam && !rawNickname) {
    throw createError_("MISSING_USER", "必須提供 userId 或 nickname 才能讀取雲端牌組。");
  }

  const ss = getSpreadsheet_();
  const sheets = ensureSheets_(ss);
  const users = readAllUsers_(sheets.usersSheet);

  const user = resolveAuthenticatedUser_(
    sheets.usersSheet,
    users,
    userIdParam,
    rawNickname,
    pin,
    false,
    null
  );

  const decks = getUserDecks_(sheets.decksSheet, user.userId);
  return {
    ok: true,
    maxSlots: MAX_DECK_SLOTS,
    decks: decks
  };
}

/**
 * action = "saveDeck"
 * 參數：userId 或 nickname, pin (若帳號設有 PIN 則必填), slot (1|2|3), name (1-24字元), heroId, cards (20張合法卡ID)
 */
function handleSaveDeck_(params) {
  const userIdParam = String(params.userId || "").trim();
  const rawNickname = params.nickname != null ? String(params.nickname).trim() : "";
  const pin = sanitizePin_(params.pin);

  if (!userIdParam && !rawNickname) {
    throw createError_("MISSING_USER", "必須提供 userId 或 nickname 才能儲存雲端牌組。");
  }

  const slot = normalizeDeckSlot_(params.slot);
  const name = sanitizeCustomDeckName_(params.name);
  const heroId = normalizeHero_(params.heroId, "heroId");
  const cards = validateDeckCards_(params.cards);

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const ss = getSpreadsheet_();
    const sheets = ensureSheets_(ss);
    const users = readAllUsers_(sheets.usersSheet);
    const nowIso = new Date().toISOString();

    const user = resolveAuthenticatedUser_(
      sheets.usersSheet,
      users,
      userIdParam,
      rawNickname,
      pin,
      true,
      nowIso
    );

    const deckKey = buildDeckKey_(user.userId, slot);
    const allDecks = readAllDecks_(sheets.decksSheet);

    const record = {
      deckKey: deckKey,
      userId: user.userId,
      nickname: user.nickname,
      slot: slot,
      name: name,
      heroId: heroId,
      cards: cards,
      cardsJson: JSON.stringify(cards),
      updatedAt: nowIso
    };

    const matchingRows = [];
    for (let i = 0; i < allDecks.length; i++) {
      if (allDecks[i].deckKey === deckKey) {
        matchingRows.push(allDecks[i].rowIndex);
      }
    }

    if (matchingRows.length > 0) {
      sheets.decksSheet
        .getRange(matchingRows[0], 1, 1, DECKS_HEADERS.length)
        .setValues([deckToRow_(record)]);
      for (let d = matchingRows.length - 1; d >= 1; d--) {
        sheets.decksSheet.deleteRow(matchingRows[d]);
      }
    } else {
      sheets.decksSheet.appendRow(deckToRow_(record));
    }

    const decks = getUserDecks_(sheets.decksSheet, user.userId);
    return {
      ok: true,
      maxSlots: MAX_DECK_SLOTS,
      savedSlot: slot,
      decks: decks
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * action = "deleteDeck"
 * 參數：userId 或 nickname, pin (若帳號設有 PIN 則必填), slot (1|2|3)
 */
function handleDeleteDeck_(params) {
  const userIdParam = String(params.userId || "").trim();
  const rawNickname = params.nickname != null ? String(params.nickname).trim() : "";
  const pin = sanitizePin_(params.pin);

  if (!userIdParam && !rawNickname) {
    throw createError_("MISSING_USER", "必須提供 userId 或 nickname 才能刪除雲端牌組。");
  }

  const slot = normalizeDeckSlot_(params.slot);

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const ss = getSpreadsheet_();
    const sheets = ensureSheets_(ss);
    const users = readAllUsers_(sheets.usersSheet);

    const user = resolveAuthenticatedUser_(
      sheets.usersSheet,
      users,
      userIdParam,
      rawNickname,
      pin,
      false,
      null
    );

    const deckKey = buildDeckKey_(user.userId, slot);
    const allDecks = readAllDecks_(sheets.decksSheet);

    for (let i = allDecks.length - 1; i >= 0; i--) {
      if (allDecks[i].deckKey === deckKey) {
        sheets.decksSheet.deleteRow(allDecks[i].rowIndex);
      }
    }

    const decks = getUserDecks_(sheets.decksSheet, user.userId);
    return {
      ok: true,
      maxSlots: MAX_DECK_SLOTS,
      deletedSlot: slot,
      decks: decks
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * action = "getStorySave"
 * 參數：userId 或 nickname, pin (若帳號設有 PIN 則必填)
 */
function handleGetStorySave_(params) {
  const userIdParam = String(params.userId || "").trim();
  const rawNickname = params.nickname != null ? String(params.nickname).trim() : "";
  const pin = sanitizePin_(params.pin);

  if (!userIdParam && !rawNickname) {
    throw createError_("MISSING_USER", "必須提供 userId 或 nickname 才能讀取故事模式雲端存檔。");
  }

  const ss = getSpreadsheet_();
  const sheets = ensureSheets_(ss);
  const users = readAllUsers_(sheets.usersSheet);

  const user = resolveAuthenticatedUser_(
    sheets.usersSheet,
    users,
    userIdParam,
    rawNickname,
    pin,
    false,
    null
  );

  const allSaves = readAllStorySaves_(sheets.storySavesSheet);
  const found = findStorySaveByUserId_(allSaves, user.userId);

  return {
    ok: true,
    storySave: found ? found.storySave : null
  };
}

/**
 * action = "saveStorySave"
 * 參數：userId 或 nickname, pin (若帳號設有 PIN 則必填), storySave (ancient_dawn_story_save_v1 物件或 JSON 字串)
 * 自動與既有雲端存檔合併永久解鎖 unlocks 與 endingsCleared，防止跨裝置或重置本週目誤清圖鑑
 */
function handleSaveStorySave_(params) {
  const userIdParam = String(params.userId || "").trim();
  const rawNickname = params.nickname != null ? String(params.nickname).trim() : "";
  const pin = sanitizePin_(params.pin);

  if (!userIdParam && !rawNickname) {
    throw createError_("MISSING_USER", "必須提供 userId 或 nickname 才能儲存故事模式雲端存檔。");
  }

  const rawSave = params.storySave !== undefined
    ? params.storySave
    : (params.save !== undefined ? params.save : params.storyJson);

  if (rawSave === undefined || rawSave === null || rawSave === "") {
    throw createError_("INVALID_STORY_SAVE", "必須提供有效的 storySave 存檔物件。");
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const ss = getSpreadsheet_();
    const sheets = ensureSheets_(ss);
    const users = readAllUsers_(sheets.usersSheet);
    const nowIso = new Date().toISOString();

    const user = resolveAuthenticatedUser_(
      sheets.usersSheet,
      users,
      userIdParam,
      rawNickname,
      pin,
      true,
      nowIso
    );

    const allSaves = readAllStorySaves_(sheets.storySavesSheet);
    const matchingRows = [];
    let existingSave = null;
    for (let i = 0; i < allSaves.length; i++) {
      if (allSaves[i].userId === user.userId) {
        matchingRows.push(allSaves[i].rowIndex);
        if (!existingSave && allSaves[i].storySave) {
          existingSave = allSaves[i].storySave;
        }
      }
    }

    const normalized = normalizeStorySave_(rawSave, existingSave, nowIso);
    const storyJson = JSON.stringify(normalized);
    if (storyJson.length > MAX_STORY_JSON_LENGTH) {
      throw createError_("INVALID_STORY_SAVE", "故事存檔內容超過允許上限（32KB）。");
    }

    const record = {
      userId: user.userId,
      nickname: user.nickname,
      version: normalized.version,
      ngPlus: normalized.ngPlus,
      chapter: normalized.chapter,
      whitePts: normalized.whitePts,
      blackPts: normalized.blackPts,
      storyJson: storyJson,
      updatedAt: nowIso
    };

    if (matchingRows.length > 0) {
      sheets.storySavesSheet
        .getRange(matchingRows[0], 1, 1, STORY_SAVES_HEADERS.length)
        .setValues([storySaveToRow_(record)]);
      for (let d = matchingRows.length - 1; d >= 1; d--) {
        sheets.storySavesSheet.deleteRow(matchingRows[d]);
      }
    } else {
      sheets.storySavesSheet.appendRow(storySaveToRow_(record));
    }

    return {
      ok: true,
      storySave: normalized,
      updatedAt: nowIso
    };
  } finally {
    lock.releaseLock();
  }
}

/* ==================== 三模式計分與四分頁排行榜核心 ==================== */

function calcMatchScore_(opts) {
  if (opts.result !== "win") return 0;

  const mode = opts.mode;
  const myTurns = Math.max(0, Math.floor(toNumber_(opts.myTurns, 0)));

  if (mode === "standard") {
    const base = opts.difficulty === "hard" ? 40 : opts.difficulty === "normal" ? 25 : 15;
    const speed = Math.max(0, 14 - myTurns) * 2;
    const maxHp = opts.maxHp > 0 ? opts.maxHp : (HERO_MAX_HP[opts.playerHero] || 7);
    const hpBonus = opts.hp >= maxHp / 2 ? 5 : 0;
    return base + speed + hpBonus;
  }

  if (mode === "story") {
    const isBoss = Boolean(opts.isBoss);
    const base = isBoss ? 100 : 20;
    const speed = isBoss ? Math.max(0, 16 - myTurns) * 3 : Math.max(0, 12 - myTurns) * 2;
    const itemBonus = isBoss ? Math.max(0, Math.floor(toNumber_(opts.unusedItems, 0))) * 10 : 0;
    const raw = base + speed + itemBonus;
    return Math.round(opts.ngPlus ? raw * 1.5 : raw);
  }

  if (mode === "puzzle") {
    return 50 + (opts.isPerfect ? 25 : 0);
  }

  return 0;
}

function buildLeaderboardBoards_(users, allMatches, storySaveMap) {
  const statsByUid = {};

  for (let i = 0; i < users.length; i++) {
    const u = users[i];
    statsByUid[u.userId] = {
      user: u,
      standardScore: 0,
      standardHardWins: 0,
      standardBestTurns: 0,
      standardAchievedAt: "",
      storyBestByStage: {},
      storyEndings: {},
      storyHardWins: 0,
      storyBestTurns: 0,
      storyAchievedAt: "",
      puzzleBestByStage: {},
      puzzleHardWins: 0,
      puzzleBestTurns: 0,
      puzzleAchievedAt: "",
      overallHardWins: 0,
      overallBestTurns: 0,
      overallAchievedAt: ""
    };

    // 併入雲端故事存檔中的永久通關結局（支援雙結局 +100 加成）
    const saveRow = storySaveMap[u.userId];
    if (saveRow && saveRow.storySave && Array.isArray(saveRow.storySave.endingsCleared)) {
      const ends = saveRow.storySave.endingsCleared;
      for (let e = 0; e < ends.length; e++) {
        const tag = String(ends[e] || "").trim().toLowerCase();
        if (tag === "white" || tag === "black") {
          statsByUid[u.userId].storyEndings[tag] = true;
        }
      }
      if (statsByUid[u.userId].storyEndings.white && statsByUid[u.userId].storyEndings.black) {
        const ts = saveRow.updatedAt || (saveRow.storySave && saveRow.storySave.updatedAt) || "";
        if (ts) {
          statsByUid[u.userId].storyAchievedAt = ts;
        }
      }
    }
  }

  // 依時間順序掃描對戰紀錄，精確追蹤各分頁最佳分與首次達成時間
  for (let i = 0; i < allMatches.length; i++) {
    const m = allMatches[i];
    const st = statsByUid[m.userId];
    if (!st || m.result !== "win") continue;

    const effTurns = m.myTurns > 0 ? m.myTurns : (m.turns > 0 ? m.turns : 0);
    const isHard = m.difficulty === "hard";
    const ts = m.timestamp || "";

    if (isHard) st.overallHardWins += 1;
    if (effTurns > 0 && (st.overallBestTurns === 0 || effTurns < st.overallBestTurns)) {
      st.overallBestTurns = effTurns;
    }

    if (m.mode === "standard") {
      if (isHard) st.standardHardWins += 1;
      if (effTurns > 0 && (st.standardBestTurns === 0 || effTurns < st.standardBestTurns)) {
        st.standardBestTurns = effTurns;
      }
      if (m.score > 0) {
        st.standardScore += m.score;
        if (ts) {
          st.standardAchievedAt = ts;
          st.overallAchievedAt = pickLaterIso_(st.overallAchievedAt, ts);
        }
      }
    } else if (m.mode === "story") {
      if (isHard) st.storyHardWins += 1;
      if (effTurns > 0 && (st.storyBestTurns === 0 || effTurns < st.storyBestTurns)) {
        st.storyBestTurns = effTurns;
      }

      const stageKey = extractStageKey_("story", m.stageInfo, m.aiHero);
      const prevBest = st.storyBestByStage[stageKey] || 0;
      if (m.score > prevBest) {
        st.storyBestByStage[stageKey] = m.score;
        if (ts) {
          st.storyAchievedAt = ts;
          st.overallAchievedAt = pickLaterIso_(st.overallAchievedAt, ts);
        }
      }

      // 擊敗黑王 BOSS = 通關白王線結局；擊敗白王 BOSS = 通關黑王線結局
      const hadBothBefore = Boolean(st.storyEndings.white && st.storyEndings.black);
      if (stageKey === "boss_black" || m.aiHero === "boss_black_king") {
        st.storyEndings.white = true;
      }
      if (stageKey === "boss_white" || m.aiHero === "boss_white_king") {
        st.storyEndings.black = true;
      }
      if (hasBothEndingsTag_(m.stageInfo)) {
        st.storyEndings.white = true;
        st.storyEndings.black = true;
      }
      const hasBothNow = Boolean(st.storyEndings.white && st.storyEndings.black);
      if (!hadBothBefore && hasBothNow && ts) {
        st.storyAchievedAt = pickLaterIso_(st.storyAchievedAt, ts);
        st.overallAchievedAt = pickLaterIso_(st.overallAchievedAt, ts);
      }
    } else if (m.mode === "puzzle") {
      if (isHard) st.puzzleHardWins += 1;
      if (effTurns > 0 && (st.puzzleBestTurns === 0 || effTurns < st.puzzleBestTurns)) {
        st.puzzleBestTurns = effTurns;
      }

      const stageKey = extractStageKey_("puzzle", m.stageInfo, m.aiHero);
      const prevBest = st.puzzleBestByStage[stageKey] || 0;
      if (m.score > prevBest) {
        st.puzzleBestByStage[stageKey] = m.score;
        if (ts) {
          st.puzzleAchievedAt = ts;
          st.overallAchievedAt = pickLaterIso_(st.overallAchievedAt, ts);
        }
      }
    }
  }

  const overallList = [];
  const standardList = [];
  const storyList = [];
  const puzzleList = [];

  for (let i = 0; i < users.length; i++) {
    const u = users[i];
    const st = statsByUid[u.userId];

    let storyStageSum = 0;
    Object.keys(st.storyBestByStage).forEach(function (k) {
      storyStageSum += st.storyBestByStage[k];
    });
    const dualEndingBonus = (st.storyEndings.white && st.storyEndings.black) ? DUAL_ENDING_BONUS : 0;
    const storyScore = storyStageSum + dualEndingBonus;

    let puzzleScore = 0;
    Object.keys(st.puzzleBestByStage).forEach(function (k) {
      puzzleScore += st.puzzleBestByStage[k];
    });

    const standardScore = st.standardScore;
    const totalScore = standardScore + storyScore + puzzleScore;

    const overallAchievedAt = totalScore > 0
      ? (pickLaterIso_(st.overallAchievedAt, st.storyAchievedAt) || u.createdAt)
      : u.createdAt;

    const baseFields = serializeUser_(u);
    baseFields.totalScore = totalScore;
    baseFields.standardScore = standardScore;
    baseFields.storyScore = storyScore;
    baseFields.puzzleScore = puzzleScore;
    baseFields.dualEndingBonus = dualEndingBonus;

    const overallEntry = Object.assign({}, baseFields, {
      score: totalScore,
      hardWins: st.overallHardWins,
      bestTurns: st.overallBestTurns,
      firstAchievedAt: overallAchievedAt
    });
    overallList.push(overallEntry);

    if (standardScore > 0) {
      standardList.push(Object.assign({}, baseFields, {
        score: standardScore,
        hardWins: st.standardHardWins,
        bestTurns: st.standardBestTurns,
        firstAchievedAt: st.standardAchievedAt || u.createdAt
      }));
    }

    if (storyScore > 0) {
      storyList.push(Object.assign({}, baseFields, {
        score: storyScore,
        hardWins: st.storyHardWins,
        bestTurns: st.storyBestTurns,
        firstAchievedAt: st.storyAchievedAt || u.createdAt
      }));
    }

    if (puzzleScore > 0) {
      puzzleList.push(Object.assign({}, baseFields, {
        score: puzzleScore,
        hardWins: st.puzzleHardWins,
        bestTurns: st.puzzleBestTurns,
        firstAchievedAt: st.puzzleAchievedAt || u.createdAt
      }));
    }
  }

  return {
    overall: sortAndRankEntries_(overallList),
    standard: sortAndRankEntries_(standardList),
    story: sortAndRankEntries_(storyList),
    puzzle: sortAndRankEntries_(puzzleList)
  };
}

/**
 * 排行榜排序規則：
 * ① score 降冪 → ② hardWins 降冪 → ③ bestTurns 升冪（>0 優先）→ ④ firstAchievedAt 升冪
 * （同為 0 分之舊紀錄追加 rating 降冪 → wins 降冪 → createdAt 升冪）
 */
function sortAndRankEntries_(entries) {
  const sorted = entries.slice().sort(function (a, b) {
    if (b.score !== a.score) return b.score - a.score;
    if (b.hardWins !== a.hardWins) return b.hardWins - a.hardWins;

    const aHasTurns = a.bestTurns > 0;
    const bHasTurns = b.bestTurns > 0;
    if (aHasTurns !== bHasTurns) return aHasTurns ? -1 : 1;
    if (aHasTurns && bHasTurns && a.bestTurns !== b.bestTurns) {
      return a.bestTurns - b.bestTurns;
    }

    const timeCmp = String(a.firstAchievedAt || "").localeCompare(String(b.firstAchievedAt || ""));
    if (timeCmp !== 0) return timeCmp;

    if (b.rating !== a.rating) return b.rating - a.rating;
    if (b.wins !== a.wins) return b.wins - a.wins;
    return String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
  });

  for (let i = 0; i < sorted.length; i++) {
    sorted[i].rank = i + 1;
  }
  return sorted;
}

function findRankInBoard_(board, userId) {
  for (let i = 0; i < board.length; i++) {
    if (board[i].userId === userId) return board[i].rank || (i + 1);
  }
  return board.length;
}

function findEntryInBoard_(board, userId) {
  for (let i = 0; i < board.length; i++) {
    if (board[i].userId === userId) return board[i];
  }
  return null;
}

function buildStageInfo_(params, mode, aiHero, chapter, isBoss, ngPlus, endingsCleared) {
  let raw = String(params.stageInfo || "").replace(/[\r\n\t]+/g, " ").trim();

  if (!raw) {
    if (mode === "story") {
      let base = "story";
      if (isBoss || aiHero === "boss_black_king" || aiHero === "boss_white_king") {
        base = aiHero === "boss_white_king" ? "boss_white" : "boss_black";
      } else if (chapter >= 1 && chapter <= 5) {
        base = "ch" + chapter;
      }
      raw = ngPlus ? (base + "|ng+") : base;
    } else if (mode === "puzzle") {
      raw = String(params.puzzleId || "p1").trim().toLowerCase() || "p1";
    }
  } else if (mode === "story" && ngPlus && raw.toLowerCase().indexOf("ng+") === -1) {
    raw = raw + "|ng+";
  }

  if (mode === "story" &&
      endingsCleared.indexOf("white") !== -1 &&
      endingsCleared.indexOf("black") !== -1 &&
      raw.indexOf("both_endings") === -1) {
    raw = raw ? (raw + "|both_endings") : "story|both_endings";
  }

  return raw.slice(0, 64);
}

function extractStageKey_(mode, stageInfo, aiHero) {
  const raw = String(stageInfo || "").trim().toLowerCase();
  const base = raw ? raw.split(/[|/:]/)[0].trim() : "";

  if (mode === "story") {
    if (base === "boss_black_king" || base === "boss_black" || base === "ch6_white") return "boss_black";
    if (base === "boss_white_king" || base === "boss_white" || base === "ch6_black") return "boss_white";
    if (/^ch[1-5]$/.test(base)) return base;
    if (aiHero === "boss_black_king") return "boss_black";
    if (aiHero === "boss_white_king") return "boss_white";
    return base || "story_stage";
  }

  if (mode === "puzzle") {
    return base || "p1";
  }

  return base;
}

function hasBothEndingsTag_(stageInfo) {
  const s = String(stageInfo || "").toLowerCase();
  return s.indexOf("both_endings") !== -1;
}

function pickLaterIso_(a, b) {
  if (!a) return b || "";
  if (!b) return a || "";
  return String(a) >= String(b) ? a : b;
}

/* ==================== 資料讀取與轉換輔助函式 ==================== */

function resolveAuthenticatedUser_(usersSheet, users, userIdParam, rawNickname, pin, autoCreate, nowIso) {
  let user = null;
  if (userIdParam) {
    user = findUserById_(users, userIdParam);
  }
  if (!user && rawNickname) {
    const cleanNick = sanitizeNickname_(rawNickname);
    user = findUserByNickname_(users, cleanNick);
  }

  if (user) {
    verifyUserPin_(
      user,
      pin,
      "此騎士帳號受 PIN 碼保護，請提供正確 PIN 碼。",
      "PIN 碼驗證失敗，無權操作此騎士帳號。"
    );
    return user;
  }

  if (!autoCreate || !rawNickname) {
    throw createError_("USER_NOT_FOUND", "找不到對應的玩家帳號：" + (userIdParam || rawNickname));
  }

  const cleanNick = sanitizeNickname_(rawNickname);
  const stamp = nowIso || new Date().toISOString();
  const created = {
    rowIndex: usersSheet.getLastRow() + 1,
    userId: generateUserId_(),
    nickname: cleanNick,
    pinHash: pin ? hashPin_(pin) : "",
    createdAt: stamp,
    lastLogin: stamp,
    totalGames: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    winRate: 0,
    favHero: "",
    currentStreak: 0,
    bestStreak: 0,
    rating: STARTING_RATING
  };
  usersSheet.appendRow(userToRow_(created));
  users.push(created);
  return created;
}

function verifyUserPin_(user, pin, requiredMsg, invalidMsg) {
  if (!user.pinHash) return;
  if (!pin) {
    throw createError_("PIN_REQUIRED", requiredMsg);
  }
  if (hashPin_(pin) !== user.pinHash) {
    throw createError_("INVALID_PIN", invalidMsg);
  }
}

function readAllUsers_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];

  const values = sheet.getRange(2, 1, lastRow - 1, USERS_HEADERS.length).getValues();
  const list = [];

  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const userId = String(row[0] || "").trim();
    const nickname = String(row[1] || "").trim();
    if (!userId && !nickname) continue;

    list.push({
      rowIndex: i + 2,
      userId: userId,
      nickname: nickname,
      pinHash: String(row[2] || "").trim(),
      createdAt: formatCellDate_(row[3]),
      lastLogin: formatCellDate_(row[4]),
      totalGames: Math.max(0, Math.floor(toNumber_(row[5], 0))),
      wins: Math.max(0, Math.floor(toNumber_(row[6], 0))),
      losses: Math.max(0, Math.floor(toNumber_(row[7], 0))),
      draws: Math.max(0, Math.floor(toNumber_(row[8], 0))),
      winRate: Math.round(toNumber_(row[9], 0) * 10) / 10,
      favHero: String(row[10] || "").trim(),
      currentStreak: Math.max(0, Math.floor(toNumber_(row[11], 0))),
      bestStreak: Math.max(0, Math.floor(toNumber_(row[12], 0))),
      rating: Math.floor(toNumber_(row[13], STARTING_RATING))
    });
  }

  return list;
}

function readAllMatches_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];

  const values = sheet.getRange(2, 1, lastRow - 1, MATCHES_HEADERS.length).getValues();
  const list = [];

  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const matchId = String(row[0] || "").trim();
    if (!matchId) continue;

    const rawScore = row[15];
    const rawMyTurns = row[16];
    const rawStageInfo = row[17];

    list.push({
      matchId: matchId,
      timestamp: formatCellDate_(row[1]),
      userId: String(row[2] || "").trim(),
      nickname: String(row[3] || "").trim(),
      mode: String(row[4] || "standard").trim(),
      difficulty: String(row[5] || "normal").trim(),
      playerHero: String(row[6] || "").trim(),
      aiHero: String(row[7] || "").trim(),
      result: String(row[8] || "").trim(),
      turns: Math.max(0, Math.floor(toNumber_(row[9], 0))),
      playerHp: Math.floor(toNumber_(row[10], 0)),
      aiHp: Math.floor(toNumber_(row[11], 0)),
      firstPlayer: String(row[12] || "player").trim(),
      deckName: String(row[13] || "").trim(),
      ratingDelta: Math.floor(toNumber_(row[14], 0)),
      score: (rawScore === "" || rawScore === null || rawScore === undefined)
        ? 0
        : Math.max(0, Math.floor(toNumber_(rawScore, 0))),
      myTurns: (rawMyTurns === "" || rawMyTurns === null || rawMyTurns === undefined)
        ? 0
        : Math.max(0, Math.floor(toNumber_(rawMyTurns, 0))),
      stageInfo: String(rawStageInfo || "").trim()
    });
  }

  return list;
}

function readAllDecks_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];

  const values = sheet.getRange(2, 1, lastRow - 1, DECKS_HEADERS.length).getValues();
  const list = [];

  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const deckKey = String(row[0] || "").trim();
    const userId = String(row[1] || "").trim();
    if (!deckKey && !userId) continue;

    let cards = [];
    const cardsJson = String(row[6] || "").trim();
    if (cardsJson) {
      try {
        const parsed = JSON.parse(cardsJson);
        if (Array.isArray(parsed)) {
          cards = parsed.map(function (id) { return String(id || "").trim(); });
        }
      } catch (e) {
        cards = [];
      }
    }

    const slot = Math.floor(toNumber_(row[3], 0));
    list.push({
      rowIndex: i + 2,
      deckKey: deckKey || buildDeckKey_(userId, slot),
      userId: userId,
      nickname: String(row[2] || "").trim(),
      slot: slot,
      name: String(row[4] || "").trim(),
      heroId: String(row[5] || "leo").trim(),
      cards: cards,
      updatedAt: formatCellDate_(row[7])
    });
  }

  return list;
}

function readAllStorySaves_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];

  const values = sheet.getRange(2, 1, lastRow - 1, STORY_SAVES_HEADERS.length).getValues();
  const list = [];

  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const userId = String(row[0] || "").trim();
    if (!userId) continue;

    let parsedSave = null;
    const rawJson = String(row[7] || "").trim();
    if (rawJson) {
      try {
        const obj = JSON.parse(rawJson);
        if (obj && typeof obj === "object" && !Array.isArray(obj)) {
          parsedSave = obj;
        }
      } catch (e) {
        parsedSave = null;
      }
    }

    list.push({
      rowIndex: i + 2,
      userId: userId,
      nickname: String(row[1] || "").trim(),
      version: Math.max(1, Math.floor(toNumber_(row[2], 1))),
      ngPlus: toBoolean_(row[3]),
      chapter: Math.max(0, Math.floor(toNumber_(row[4], 0))),
      whitePts: Math.max(0, Math.floor(toNumber_(row[5], 0))),
      blackPts: Math.max(0, Math.floor(toNumber_(row[6], 0))),
      storySave: parsedSave,
      updatedAt: formatCellDate_(row[8])
    });
  }

  return list;
}

function buildStorySaveMap_(rows) {
  const map = {};
  for (let i = 0; i < rows.length; i++) {
    map[rows[i].userId] = rows[i];
  }
  return map;
}

function findStorySaveByUserId_(rows, userId) {
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].userId === userId) return rows[i];
  }
  return null;
}

function normalizeStorySave_(rawInput, existingSave, nowIso) {
  let obj = rawInput;
  if (typeof obj === "string") {
    try {
      obj = JSON.parse(obj);
    } catch (e) {
      throw createError_("INVALID_STORY_SAVE", "storySave 必須為有效的 JSON 物件。");
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    throw createError_("INVALID_STORY_SAVE", "storySave 必須為物件格式。");
  }

  const base = Object.assign({}, obj);
  const prevUnlocks = (existingSave && existingSave.unlocks && typeof existingSave.unlocks === "object")
    ? existingSave.unlocks
    : {};
  const nextUnlocks = (obj.unlocks && typeof obj.unlocks === "object") ? obj.unlocks : {};

  // 永久解鎖採聯集合併，防止跨裝置或重置本週目時遺失已解鎖英雄／卡牌
  const mergedUnlocks = Object.assign({}, prevUnlocks, nextUnlocks, {
    sera: Boolean(prevUnlocks.sera || nextUnlocks.sera),
    ash_archer: Boolean(prevUnlocks.ash_archer || nextUnlocks.ash_archer),
    white_king: Boolean(prevUnlocks.white_king || nextUnlocks.white_king),
    black_king: Boolean(prevUnlocks.black_king || nextUnlocks.black_king)
  });

  // 永久通關結局採聯集合併
  const prevEndings = normalizeEndingsArray_(existingSave ? existingSave.endingsCleared : []);
  const nextEndings = normalizeEndingsArray_(obj.endingsCleared);
  const mergedEndings = prevEndings.slice();
  for (let i = 0; i < nextEndings.length; i++) {
    if (mergedEndings.indexOf(nextEndings[i]) === -1) {
      mergedEndings.push(nextEndings[i]);
    }
  }

  base.version = Math.max(1, Math.floor(toNumber_(obj.version, 1)));
  base.ngPlus = toBoolean_(obj.ngPlus);
  base.chapter = Math.max(0, Math.floor(toNumber_(obj.chapter, 0)));
  base.whitePts = Math.max(0, Math.floor(toNumber_(obj.whitePts, 0)));
  base.blackPts = Math.max(0, Math.floor(toNumber_(obj.blackPts, 0)));
  base.lostMemories = normalizeStringArray_(obj.lostMemories, 32);
  base.backpackItemIds = normalizeStringArray_(obj.backpackItemIds, 32);
  base.tutorialEnabled = obj.tutorialEnabled === undefined ? true : toBoolean_(obj.tutorialEnabled);
  base.tutorialSeenSteps = normalizeIntArray_(obj.tutorialSeenSteps, 32);
  base.unlocks = mergedUnlocks;
  base.endingsCleared = mergedEndings;
  base.updatedAt = nowIso;

  return base;
}

function storySaveToRow_(s) {
  return [
    safeSheetText_(s.userId),
    safeSheetText_(s.nickname),
    s.version,
    Boolean(s.ngPlus),
    s.chapter,
    s.whitePts,
    s.blackPts,
    s.storyJson,
    s.updatedAt
  ];
}

function getUserDecks_(decksSheet, userId) {
  const allDecks = readAllDecks_(decksSheet);
  const bySlot = {};

  for (let i = 0; i < allDecks.length; i++) {
    const d = allDecks[i];
    if (d.userId !== userId) continue;
    if (d.slot < 1 || d.slot > MAX_DECK_SLOTS) continue;
    bySlot[d.slot] = serializeDeck_(d);
  }

  const result = [];
  for (let s = 1; s <= MAX_DECK_SLOTS; s++) {
    if (bySlot[s]) {
      result.push(bySlot[s]);
    }
  }
  return result;
}

function serializeDeck_(d) {
  return {
    slot: d.slot,
    name: d.name,
    heroId: d.heroId,
    cards: Array.isArray(d.cards) ? d.cards.slice() : [],
    updatedAt: d.updatedAt
  };
}

function deckToRow_(d) {
  return [
    safeSheetText_(d.deckKey),
    safeSheetText_(d.userId),
    safeSheetText_(d.nickname),
    d.slot,
    safeSheetText_(d.name),
    d.heroId,
    d.cardsJson || JSON.stringify(d.cards || []),
    d.updatedAt
  ];
}

function buildDeckKey_(userId, slot) {
  return userId + "#" + slot;
}

function userToRow_(u) {
  return [
    safeSheetText_(u.userId),
    safeSheetText_(u.nickname),
    u.pinHash || "",
    u.createdAt,
    u.lastLogin,
    u.totalGames,
    u.wins,
    u.losses,
    u.draws,
    u.winRate,
    u.favHero || "",
    u.currentStreak,
    u.bestStreak,
    u.rating
  ];
}

function matchToRow_(m) {
  return [
    safeSheetText_(m.matchId),
    m.timestamp,
    safeSheetText_(m.userId),
    safeSheetText_(m.nickname),
    m.mode,
    m.difficulty,
    m.playerHero,
    m.aiHero,
    m.result,
    m.turns,
    m.playerHp,
    m.aiHp,
    m.firstPlayer,
    safeSheetText_(m.deckName),
    m.ratingDelta,
    m.score,
    m.myTurns,
    safeSheetText_(m.stageInfo || "")
  ];
}

function serializeUser_(u) {
  return {
    userId: u.userId,
    nickname: u.nickname,
    hasPin: Boolean(u.pinHash),
    createdAt: u.createdAt,
    lastLogin: u.lastLogin,
    totalGames: u.totalGames,
    wins: u.wins,
    losses: u.losses,
    draws: u.draws,
    winRate: u.winRate,
    favHero: u.favHero,
    currentStreak: u.currentStreak,
    bestStreak: u.bestStreak,
    rating: u.rating
  };
}

function computeFavoriteHero_(matchesSheet, userId, latestHero) {
  const lastRow = matchesSheet.getLastRow();
  if (lastRow <= 1) return latestHero || "";

  const uidCol = matchesSheet.getRange(2, 3, lastRow - 1, 1).getValues();
  const heroCol = matchesSheet.getRange(2, 7, lastRow - 1, 1).getValues();

  const counts = {};
  for (let i = 0; i < uidCol.length; i++) {
    if (String(uidCol[i][0] || "").trim() !== userId) continue;
    const h = String(heroCol[i][0] || "").trim();
    if (!h) continue;
    counts[h] = (counts[h] || 0) + 1;
  }

  let bestHero = latestHero || "";
  let bestCount = counts[bestHero] || 0;

  Object.keys(counts).forEach(function (heroId) {
    if (counts[heroId] > bestCount) {
      bestCount = counts[heroId];
      bestHero = heroId;
    }
  });

  return bestHero;
}

function calculateRatingDelta_(mode, difficulty, result) {
  if (mode !== "standard") {
    return 0;
  }
  const tier = RATING_TABLE[difficulty] || RATING_TABLE.normal;
  return tier[result] != null ? tier[result] : 0;
}

/* ==================== 驗證、雜湊與工具函式 ==================== */

function findUserById_(users, userId) {
  for (let i = 0; i < users.length; i++) {
    if (users[i].userId === userId) return users[i];
  }
  return null;
}

function findUserByNickname_(users, nickname) {
  const target = String(nickname || "").trim().toLowerCase();
  for (let i = 0; i < users.length; i++) {
    if (String(users[i].nickname || "").trim().toLowerCase() === target) {
      return users[i];
    }
  }
  return null;
}

function sanitizeNickname_(raw) {
  const clean = String(raw == null ? "" : raw)
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (clean.length < 1 || clean.length > 20) {
    throw createError_("INVALID_NICKNAME", "騎士暱稱長度必須為 1 至 20 個字元。");
  }
  return clean;
}

function sanitizePin_(raw) {
  if (raw == null || raw === "") return "";
  const clean = String(raw).trim();
  if (clean.length > 20) {
    throw createError_("INVALID_PIN", "PIN 碼長度不可超過 20 個字元。");
  }
  return clean;
}

function sanitizeDeckName_(raw) {
  const clean = String(raw == null ? "" : raw)
    .replace(/[\r\n\t]+/g, " ")
    .trim();
  if (!clean) return "標準牌組";
  return clean.slice(0, 40);
}

function sanitizeCustomDeckName_(raw) {
  const clean = String(raw == null ? "" : raw)
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (clean.length < 1 || clean.length > 24) {
    throw createError_("INVALID_DECK_NAME", "牌組名稱長度必須為 1 至 24 個字元。");
  }
  return clean;
}

function normalizeDeckSlot_(raw) {
  if (raw === null || raw === undefined || raw === "") {
    throw createError_("INVALID_SLOT", "牌組槽位 slot 必須為 1、2 或 3。");
  }
  const n = Number(raw);
  if (!isFinite(n) || Math.floor(n) !== n || n < 1 || n > MAX_DECK_SLOTS) {
    throw createError_("INVALID_SLOT", "牌組槽位 slot 必須為 1、2 或 3，收到：" + String(raw));
  }
  return n;
}

function validateDeckCards_(rawCards) {
  let cards = rawCards;
  if (typeof cards === "string") {
    try {
      cards = JSON.parse(cards);
    } catch (e) {
      throw createError_("INVALID_DECK", "cards 必須為包含 20 張卡牌 ID 的陣列。");
    }
  }

  if (!Array.isArray(cards)) {
    throw createError_("INVALID_DECK", "cards 必須為包含 20 張卡牌 ID 的陣列。");
  }

  if (cards.length !== 20) {
    throw createError_("INVALID_DECK", "牌組必須剛好為 20 張卡牌（目前 " + cards.length + " 張）。");
  }

  const normalized = [];
  const counts = {};
  let units = 0;
  let spells = 0;

  for (let i = 0; i < cards.length; i++) {
    const id = String(cards[i] == null ? "" : cards[i]).trim();
    const isUnit = UNIT_IDS.indexOf(id) !== -1;
    const isSpell = !isUnit && SPELL_IDS.indexOf(id) !== -1;

    if (!isUnit && !isSpell) {
      throw createError_("INVALID_DECK", "牌組包含無效或不可編入的卡牌 ID：" + (id || "(空白)"));
    }

    normalized.push(id);
    counts[id] = (counts[id] || 0) + 1;

    if (isUnit) {
      units += 1;
      const unitLimit = UNIT_MAX_COPIES[id] != null ? UNIT_MAX_COPIES[id] : 4;
      if (counts[id] > unitLimit) {
        throw createError_("INVALID_DECK", "超過單卡上限（" + id + " 最多 " + unitLimit + " 張）：" + id);
      }
    } else {
      spells += 1;
      const spellLimit = SINGLE_COPY_SPELLS.indexOf(id) !== -1 ? 1 : 3;
      if (counts[id] > spellLimit) {
        throw createError_(
          "INVALID_DECK",
          "超過單卡上限（" + (spellLimit === 1 ? "特殊魔法限 1 張" : "一般魔法最多 3 張") + "）：" + id
        );
      }
    }
  }

  if ((counts.white_king || 0) > 0 && (counts.black_king || 0) > 0) {
    throw createError_("KING_CONFLICT", "同一副牌組不可同時放入「白王・自由曙光」與「黑王・絕對王座」。");
  }

  if (units < 10) {
    throw createError_("INVALID_DECK", "兵種至少需要 10 張（目前 " + units + " 張）。");
  }
  if (spells > 10) {
    throw createError_("INVALID_DECK", "魔法最多只能放 10 張（目前 " + spells + " 張）。");
  }

  return normalized;
}

function normalizeMode_(raw) {
  const val = String(raw == null ? "standard" : raw).trim().toLowerCase();
  if (!val) return "standard";
  if (VALID_MODES.indexOf(val) === -1) {
    throw createError_("INVALID_MODE", "不支援的遊戲模式：" + val + "（僅接受 standard / story / puzzle）");
  }
  return val;
}

function normalizeDifficulty_(raw) {
  const val = String(raw == null ? "normal" : raw).trim().toLowerCase();
  if (!val) return "normal";
  if (VALID_DIFFICULTIES.indexOf(val) === -1) {
    throw createError_("INVALID_DIFFICULTY", "不支援的難度：" + val + "（僅接受 easy / normal / hard）");
  }
  return val;
}

function normalizeHero_(raw, fieldName) {
  const val = String(raw == null ? "" : raw).trim().toLowerCase();
  if (VALID_HEROES.indexOf(val) === -1) {
    throw createError_(
      "INVALID_HERO",
      fieldName + " 必須為有效主將 ID（leo / glen / brown / eileen / vera / sera / traveler / boss_black_king / boss_white_king），收到：" + (val || "(空白)")
    );
  }
  return val;
}

function normalizeResult_(raw) {
  const val = String(raw == null ? "" : raw).trim().toLowerCase();
  if (VALID_RESULTS.indexOf(val) === -1) {
    throw createError_("INVALID_RESULT", "result 必須為 win、loss 或 draw。");
  }
  return val;
}

function normalizeFirstPlayer_(raw) {
  if (raw === 0 || raw === "0") return "player";
  if (raw === 1 || raw === "1") return "ai";
  const val = String(raw == null ? "player" : raw).trim().toLowerCase();
  if (val === "ai" || val === "enemy") return "ai";
  return "player";
}

function normalizeEndingsArray_(raw) {
  let arr = raw;
  if (typeof arr === "string" && arr.trim()) {
    try {
      arr = JSON.parse(arr);
    } catch (e) {
      arr = arr.split(",");
    }
  }
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    const v = String(arr[i] || "").trim().toLowerCase();
    if (!v) continue;
    if (out.indexOf(v) === -1) out.push(v);
  }
  return out;
}

function normalizeStringArray_(raw, maxLen) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (let i = 0; i < raw.length && out.length < maxLen; i++) {
    const s = String(raw[i] == null ? "" : raw[i]).trim();
    if (s && out.indexOf(s) === -1) out.push(s.slice(0, 64));
  }
  return out;
}

function normalizeIntArray_(raw, maxLen) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (let i = 0; i < raw.length && out.length < maxLen; i++) {
    const n = Math.floor(toNumber_(raw[i], NaN));
    if (!isNaN(n) && out.indexOf(n) === -1) out.push(n);
  }
  return out;
}

function toBoolean_(val) {
  if (val === true || val === 1) return true;
  if (typeof val === "string") {
    const s = val.trim().toLowerCase();
    return s === "true" || s === "1" || s === "yes";
  }
  return false;
}

function hashPin_(pin) {
  if (!pin) return "";
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    PIN_SALT_PREFIX + pin,
    Utilities.Charset.UTF_8
  );
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    const v = (bytes[i] + 256) % 256;
    hex += (v < 16 ? "0" : "") + v.toString(16);
  }
  return hex;
}

function generateUserId_() {
  return "U-" + Utilities.getUuid().replace(/-/g, "").slice(0, 8).toUpperCase();
}

function handleSubmitFeedback_(params) {
  const message = String(params.message || "").trim();
  if (!message) {
    return { ok: true, skipped: true };
  }
  const nickname = String(params.nickname || "訪客").trim().slice(0, 40) || "訪客";
  const screen = String(params.screen || "").trim().slice(0, 40);
  const userAgent = String(params.userAgent || "").trim().slice(0, 200);
  const cleanMsg = message.slice(0, 1000);
  const nowIso = new Date().toISOString();

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const ss = getSpreadsheet_();
    const sheet = ensureSingleSheet_(ss, FEEDBACK_SHEET_NAME, FEEDBACK_HEADERS, [180, 120, 420, 100, 80, 260]);
    sheet.appendRow([
      nowIso,
      safeSheetText_(nickname),
      safeSheetText_(cleanMsg),
      safeSheetText_(screen),
      VERSION,
      safeSheetText_(userAgent)
    ]);
    return { ok: true, saved: true, timestamp: nowIso };
  } finally {
    lock.releaseLock();
  }
}

function handleRecordVisit_(params) {
  const visitorId = String(params.visitorId || "").trim().slice(0, 40) || ("V-" + Utilities.getUuid().replace(/-/g, "").slice(0, 8).toUpperCase());
  const device = String(params.device || "Unknown").trim().slice(0, 24);
  const screenSize = String(params.screenSize || "").trim().slice(0, 24);
  const referrer = String(params.referrer || "direct").trim().slice(0, 200);
  const userAgent = String(params.userAgent || "").trim().slice(0, 200);
  const nowDate = new Date();
  const nowIso = nowDate.toISOString();
  const dateHK = Utilities.formatDate(nowDate, "Asia/Hong_Kong", "yyyy-MM-dd");

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const ss = getSpreadsheet_();
    const sheet = ensureSingleSheet_(ss, VISITS_SHEET_NAME, VISITS_HEADERS, [180, 105, 130, 90, 105, 220, 80, 260]);
    sheet.appendRow([
      nowIso,
      dateHK,
      safeSheetText_(visitorId),
      safeSheetText_(device),
      safeSheetText_(screenSize),
      safeSheetText_(referrer),
      VERSION,
      safeSheetText_(userAgent)
    ]);
    return { ok: true, recorded: true, dateHK: dateHK };
  } finally {
    lock.releaseLock();
  }
}

function generateMatchId_(dateObj) {
  const stamp = Utilities.formatDate(dateObj, "Asia/Hong_Kong", "yyyyMMddHHmmss");
  const suffix = Utilities.getUuid().replace(/-/g, "").slice(0, 4).toUpperCase();
  return "M-" + stamp + "-" + suffix;
}

function safeSheetText_(val) {
  const str = String(val == null ? "" : val);
  if (/^[=+\-@\t\r]/.test(str)) {
    return "'" + str;
  }
  return str;
}

function formatCellDate_(val) {
  if (val instanceof Date) {
    return val.toISOString();
  }
  return String(val || "").trim();
}

function toNumber_(val, fallback) {
  const n = Number(val);
  return isNaN(n) || !isFinite(n) ? fallback : n;
}

function clampInt_(val, minVal, maxVal) {
  const n = Math.floor(val);
  if (n < minVal) return minVal;
  if (n > maxVal) return maxVal;
  return n;
}

function buildSheetUrls_(ss) {
  const id = ss.getId();
  return {
    sheetUrl: "https://docs.google.com/spreadsheets/d/" + id + "/edit",
    copyUrl: "https://docs.google.com/spreadsheets/d/" + id + "/copy"
  };
}

function createError_(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function errorResponse_(err) {
  return jsonOutput_({
    ok: false,
    code: (err && err.code) ? String(err.code) : "INTERNAL_ERROR",
    error: (err && err.message) ? String(err.message) : String(err)
  });
}

function jsonOutput_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
