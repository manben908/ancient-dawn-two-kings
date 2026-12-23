/**
 * Ancient Dawn: Two Kings｜上古曙光 v0.6
 * Google Apps Script Cloud Chronicle Backend (Code.gs)
 *
 * 綁定試算表：Ancient Dawn: Two Kings｜玩家戰績與排行榜
 * 試算表 ID：1CyIr5bh-63mvEhmyHvaKYb5iKDdd2thsMTdWKdEMUZI
 *
 * 支援端點（GET / POST，POST 建議使用 Content-Type: text/plain;charset=utf-8 以避開 CORS preflight）：
 *   - action = "ping"        : 檢查後台連線、試算表資訊與玩家／對戰數量
 *   - action = "login"       : 騎士登入或建立新帳號（支援選填 PIN 碼 SHA-256 保護）
 *   - action = "recordMatch" : 寫入對戰紀錄並自動更新玩家勝率、連勝、常用主將與積分（含 ScriptLock 防併發）
 *   - action = "leaderboard" : 取得王國排行榜與最新 20 場對戰紀錄
 *   - action = "userHistory" : 取得指定玩家的最新戰績與個人對戰歷史
 */

const SPREADSHEET_ID = "1CyIr5bh-63mvEhmyHvaKYb5iKDdd2thsMTdWKdEMUZI";
const SERVICE_NAME = "Ancient Dawn Chronicle GAS";
const API_VERSION = "1.0.0";

const USERS_SHEET_NAME = "Users";
const MATCHES_SHEET_NAME = "Matches";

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
  "ratingDelta"
];

const VALID_HEROES = ["leo", "glen", "brown", "eileen", "vera"];
const VALID_DIFFICULTIES = ["easy", "normal", "hard"];
const VALID_MODES = ["standard", "puzzle"];
const VALID_RESULTS = ["win", "loss", "draw"];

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
        // 若非 JSON（例如 x-www-form-urlencoded），保留 e.parameter 並於缺少 action 時回報格式錯誤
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
 * 確保 Users 與 Matches 工作表與標題列存在（即使複製範本後首次執行也能自動初始化）
 */
function ensureSheets_(ss) {
  const usersSheet = ensureSingleSheet_(ss, USERS_SHEET_NAME, USERS_HEADERS, [
    140, 150, 130, 175, 175, 95, 75, 75, 75, 90, 105, 110, 105, 90
  ]);
  const matchesSheet = ensureSingleSheet_(ss, MATCHES_SHEET_NAME, MATCHES_HEADERS, [
    160, 175, 140, 145, 95, 95, 105, 105, 85, 75, 85, 85, 100, 165, 100
  ]);

  return { usersSheet: usersSheet, matchesSheet: matchesSheet };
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
  }

  if (newlyInitialized) {
    const headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange
      .setFontWeight("bold")
      .setHorizontalAlignment("center")
      .setVerticalAlignment("middle")
      .setBackground("#4A1822")
      .setFontColor("#F6DF9B")
      .setWrap(true);
    sheet.setFrozenRows(1);

    if (Array.isArray(colWidths)) {
      for (let i = 0; i < colWidths.length && i < headers.length; i++) {
        sheet.setColumnWidth(i + 1, colWidths[i]);
      }
    }
  }

  return sheet;
}

/**
 * 手動初始化函式：可在 Apps Script 編輯器中直接執行一次以觸發授權並檢查工作表結構
 */
function setupSheets() {
  const ss = getSpreadsheet_();
  ensureSheets_(ss);
  return {
    ok: true,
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
    version: API_VERSION,
    sheetId: ss.getId(),
    sheetName: ss.getName(),
    sheetUrl: urls.sheetUrl,
    copyUrl: urls.copyUrl,
    userCount: Math.max(0, sheets.usersSheet.getLastRow() - 1),
    matchCount: Math.max(0, sheets.matchesSheet.getLastRow() - 1),
    serverTime: new Date().toISOString()
  };
}

/**
 * action = "login"
 * 參數：nickname (必填，1-20字元), pin (選填，最多20字元)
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
      if (existing.pinHash) {
        if (!pin) {
          throw createError_("PIN_REQUIRED", "此騎士名稱已設定 PIN 碼，請輸入 PIN 碼登入。");
        }
        if (hashPin_(pin) !== existing.pinHash) {
          throw createError_("INVALID_PIN", "PIN 碼不正確，請重新確認。");
        }
      }

      existing.lastLogin = nowIso;
      sheets.usersSheet.getRange(existing.rowIndex, 5).setValue(nowIso);

      const rank = computeUserRank_(users, existing.userId);
      return {
        ok: true,
        isNew: false,
        user: serializeUser_(existing),
        rank: rank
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

    const rank = computeUserRank_(users, newUser.userId);
    return {
      ok: true,
      isNew: true,
      user: serializeUser_(newUser),
      rank: rank
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * action = "recordMatch"
 * 參數：userId 或 nickname, pin (若帳號有設定PIN則必填), mode, difficulty,
 *       playerHero, aiHero, result (win|loss|draw), turns, playerHp, aiHp,
 *       firstPlayer (player|ai), deckName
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
  const playerHp = Math.floor(toNumber_(params.playerHp, 0));
  const aiHp = Math.floor(toNumber_(params.aiHp, 0));
  const firstPlayer = normalizeFirstPlayer_(params.firstPlayer);
  const deckName = sanitizeDeckName_(params.deckName);

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const ss = getSpreadsheet_();
    const sheets = ensureSheets_(ss);
    const users = readAllUsers_(sheets.usersSheet);
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();

    let user = null;
    if (userIdParam) {
      user = findUserById_(users, userIdParam);
    }
    if (!user && rawNickname) {
      const cleanNick = sanitizeNickname_(rawNickname);
      user = findUserByNickname_(users, cleanNick);
    }

    if (user) {
      if (user.pinHash) {
        if (!pin) {
          throw createError_("PIN_REQUIRED", "此騎士帳號受 PIN 碼保護，請提供正確 PIN 碼。");
        }
        if (hashPin_(pin) !== user.pinHash) {
          throw createError_("INVALID_PIN", "PIN 碼驗證失敗，無法寫入該騎士的對戰紀錄。");
        }
      }
    } else {
      if (!rawNickname) {
        throw createError_("USER_NOT_FOUND", "找不到對應的玩家帳號：" + userIdParam);
      }
      const cleanNick = sanitizeNickname_(rawNickname);
      user = {
        rowIndex: sheets.usersSheet.getLastRow() + 1,
        userId: generateUserId_(),
        nickname: cleanNick,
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
      sheets.usersSheet.appendRow(userToRow_(user));
      users.push(user);
    }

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
      ratingDelta: ratingDelta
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

    const rank = computeUserRank_(users, user.userId);

    return {
      ok: true,
      matchId: matchId,
      ratingDelta: ratingDelta,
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
 */
function handleLeaderboard_(params) {
  const limit = clampInt_(toNumber_(params.limit, 50), 1, 200);
  const ss = getSpreadsheet_();
  const sheets = ensureSheets_(ss);
  const urls = buildSheetUrls_(ss);

  const users = readAllUsers_(sheets.usersSheet);
  const sortedUsers = sortUsersForLeaderboard_(users);

  const players = sortedUsers.slice(0, limit).map(function (u, idx) {
    const item = serializeUser_(u);
    item.rank = idx + 1;
    return item;
  });

  const allMatches = readAllMatches_(sheets.matchesSheet);
  const recentMatches = allMatches.slice(-20).reverse();

  const res = {
    ok: true,
    players: players,
    recentMatches: recentMatches,
    totalPlayers: users.length,
    totalMatches: allMatches.length,
    sheetUrl: urls.sheetUrl,
    copyUrl: urls.copyUrl,
    updatedAt: new Date().toISOString()
  };

  // 若呼叫端附帶 userId 或 nickname，同步回傳該玩家的最新 20 場紀錄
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
  const userMatches = allMatches
    .filter(function (m) {
      return m.userId === user.userId;
    })
    .slice(-limit)
    .reverse();

  return {
    ok: true,
    user: serializeUser_(user),
    rank: computeUserRank_(users, user.userId),
    matches: userMatches
  };
}

/* ==================== 資料讀取與轉換輔助函式 ==================== */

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
      ratingDelta: Math.floor(toNumber_(row[14], 0))
    });
  }

  return list;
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
    m.ratingDelta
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

function sortUsersForLeaderboard_(users) {
  return users.slice().sort(function (a, b) {
    if (b.rating !== a.rating) return b.rating - a.rating;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.winRate !== a.winRate) return b.winRate - a.winRate;
    if (b.totalGames !== a.totalGames) return b.totalGames - a.totalGames;
    return String(a.createdAt).localeCompare(String(b.createdAt));
  });
}

function computeUserRank_(users, userId) {
  const sorted = sortUsersForLeaderboard_(users);
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i].userId === userId) return i + 1;
  }
  return sorted.length;
}

function computeFavoriteHero_(matchesSheet, userId, latestHero) {
  const lastRow = matchesSheet.getLastRow();
  if (lastRow <= 1) return latestHero || "";

  // 僅讀取 userId (欄3) 與 playerHero (欄7) 以減少記憶體開銷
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

function normalizeMode_(raw) {
  const val = String(raw == null ? "standard" : raw).trim().toLowerCase();
  if (!val) return "standard";
  if (VALID_MODES.indexOf(val) === -1) {
    throw createError_("INVALID_MODE", "不支援的遊戲模式：" + val + "（僅接受 standard / puzzle）");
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
      fieldName + " 必須為有效主將 ID（leo / glen / brown / eileen / vera），收到：" + (val || "(空白)")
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
