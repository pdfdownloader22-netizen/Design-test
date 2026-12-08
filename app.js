const BOT_API_BASE = "https://rwaweb-hp11.onrender.com";            // OLD DB (100% UNCHANGED)
const NEW_BOT_API_BASE = "https://pdfsownlaoder.onrender.com";      // NEW UNLIMITED-DB + CONTENT VAULT

// UPGRADED RWA v1 SERVER + CLOUDFLARE WORKER + LEGACY FALLBACK
const WORKER_BASE = "https://wild-surf-3c1b.miniappr22.workers.dev";
const WORKER_API_PROXY = `${WORKER_BASE}/api?url=`;
window.WORKER_RAW_PROXY = `${WORKER_BASE}/proxy?url=`;

const API_BASE = "https://api-prod.rojgarwithankit.co.in";
const LEGACY_API_BASE = "https://rozgarapinew.teachx.in";
const WEB_AUTH_BASE = "https://rojgarwithankit.co.in";
const PDF_VIEWER_BASE = "https://pdf-viewer.project-forge.xyz/index.html";
const AES_KEY = CryptoJS.enc.Utf8.parse("638udh3829162018");

const RWA_DEDICATED_WORKER = "https://test.src22420.workers.dev/?url=";
const TG_BOT_TOKEN = "8832643385:AAG5SZyJo7dDrvvK_dO_2pEOQK09OLeA6WM";
const TG_CHANNEL_ID = "-1004454849047";

const TS_LIST_CACHE_KEY = "rwa_paid_ts_list_cache_v3";
const STORAGE_COOKIES_KEY = "rwa_session_cookies_v3";

const RWA_CORS_SAFE_HEADERS = {
    "Client-Service": "Appx",
    "Auth-Key": "appxapi",
    "source": "website"
};

window.ACTIVE_CHALLENGE = null;
let pendingOtpRequestId = "";
let pendingOtpPurpose = "login";
let pendingResetToken = "";
let cachedCloudTokens = null;
let cachedCloudTokensAt = 0;

// --- NEW SERVER COOKIE JAR, DEVICE ID & HEADERS ENGINE ---
function generateUUIDv4() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0;
        return (c === "x" ? r : (r & 0x3 | 0x8)).toString(16);
    });
}

function getPersistentDeviceId() {
    let did = localStorage.getItem("rwa_device_id_v3");
    if (!did) { did = generateUUIDv4(); localStorage.setItem("rwa_device_id_v3", did); }
    return did;
}

function getStoredRwaCookies() {
    const baseCookie = "base_url=https%3A%2F%2Frozgarapinew.teachx.in%2F";
    try {
        const raw = localStorage.getItem(STORAGE_COOKIES_KEY);
        if (!raw) return baseCookie;
        const map = JSON.parse(raw);
        if (!map.base_url) map.base_url = "https%3A%2F%2Frozgarapinew.teachx.in%2F";
        return Object.entries(map).map(([k, v]) => `${k}=${v}`).join("; ");
    } catch { return baseCookie; }
}

function saveRwaCookiesFromHeader(cookieHeaderStr) {
    if (!cookieHeaderStr) return;
    try {
        const existing = JSON.parse(localStorage.getItem(STORAGE_COOKIES_KEY) || "{}");
        cookieHeaderStr.split(";").forEach(pair => {
            const idx = pair.indexOf("=");
            if (idx > 0) {
                const k = pair.slice(0, idx).trim(), v = pair.slice(idx + 1).trim();
                if (k && v) existing[k] = v;
            }
        });
        localStorage.setItem(STORAGE_COOKIES_KEY, JSON.stringify(existing));
    } catch {}
}

function clearStoredRwaCookies() { localStorage.removeItem(STORAGE_COOKIES_KEY); }

function cleanRawToken(tokenStr) {
    if (!tokenStr || typeof tokenStr !== "string") return "";
    return tokenStr.trim().replace(/^["']|["']$/g, "").replace(/^Authorization:\s*/i, "").replace(/^Bearer\s+/i, "").replace(/\s+/g, "").trim();
}

function isNewServerJwt(jwtStr) {
    const payload = decodeJwtPayloadObject(jwtStr);
    return Boolean(payload && (payload.sub || payload.did || payload.sid));
}

function extractDidFromJwt(jwtStr) {
    const payload = decodeJwtPayloadObject(jwtStr);
    return (payload && payload.did) ? String(payload.did) : getPersistentDeviceId();
}

function buildNewApiHeaders(tokenObj, includeJson = false, includeCookies = false, extraHeaders = {}) {
    const rawTok = tokenObj && tokenObj.token ? cleanRawToken(tokenObj.token) : "";
    const did = rawTok ? extractDidFromJwt(rawTok) : getPersistentDeviceId();
    const headers = {
        "Accept": "application/json",
        "x-device-id": did,
        "x-device-hw-id": did,
        "x-platform": "web",
        "x-os-version": "Android 13",
        "x-device-model": "Chrome 126",
        "x-app-version": "0.1.0",
        "x-app-build": "web",
        ...extraHeaders
    };
    if (includeJson) headers["Content-Type"] = "application/json";
    if (rawTok) headers["Authorization"] = `Bearer ${rawTok}`;
    if (includeCookies) headers["x-rwa-cookie"] = getStoredRwaCookies();
    return headers;
}

async function workerApiFetch(targetUrl, options = {}) {
    try {
        const res = await fetch(WORKER_API_PROXY + encodeURIComponent(targetUrl), {
            method: options.method || "GET",
            headers: options.headers || {},
            body: options.body || undefined
        });
        const setCookie = res.headers.get("x-rwa-set-cookie");
        if (setCookie) saveRwaCookiesFromHeader(setCookie);
        const text = await res.text();
        let data = null;
        try { data = JSON.parse(text); } catch { data = text; }
        return { ok: res.ok, status: res.status, data, networkError: false };
    } catch (e) {
        return { ok: false, status: 0, data: null, networkError: true, error: e.message };
    }
}

async function tryRefreshSessionToken() {
    if (!getStoredRwaCookies().includes("rwa_app_refresh=")) return null;
    const res = await workerApiFetch(`${WEB_AUTH_BASE}/api/app-session/refresh`, {
        method: "POST",
        headers: buildNewApiHeaders(null, true, true),
        body: "{}"
    });
    if (res.ok && res.data && res.data.accessToken) {
        const newTok = cleanRawToken(res.data.accessToken);
        if (window.USER_TOKENS && window.USER_TOKENS.length > 0) {
            window.USER_TOKENS[0].token = newTok;
            localStorage.setItem("rwa_user_tokens_v2", JSON.stringify(window.USER_TOKENS));
            idbSetItem("rwa_user_tokens_v2", window.USER_TOKENS);
        }
        return newTok;
    }
    return null;
}

async function fetchNewApiJSON(endpoint, tokenObj, options = {}) {
    const statusBadge = document.getElementById("apiStatus");
    const useTok = tokenObj === null ? null : (tokenObj || window.state.activeTokenObj || window.USER_TOKENS[0] || null);
    const fullUrl = endpoint.startsWith("http") ? endpoint : `${API_BASE}${endpoint}`;

    const doReq = (tok) => workerApiFetch(fullUrl, {
        method: options.method || "GET",
        headers: buildNewApiHeaders(tok, Boolean(options.body), Boolean(options.includeCookies), options.extraHeaders || {}),
        body: options.body || undefined
    });

    let res = await doReq(useTok);
    if (res.status === 401 && useTok && !useTok.isAdmin) {
        const refreshed = await tryRefreshSessionToken();
        if (refreshed) {
            useTok.token = refreshed;
            res = await doReq(useTok);
        }
    }

    if (res.ok && res.data && typeof res.data === "object") {
        if (statusBadge) statusBadge.textContent = "Live";
        return res.data;
    }
    if (statusBadge && res.networkError) statusBadge.textContent = "Vault";
    return null;
}

async function fetchPaginatedItems(baseEndpoint, tokenObj, maxPages = 8) {
    let items = [], cursor = null;
    for (let page = 0; page < maxPages; page++) {
        const sep = baseEndpoint.includes("?") ? "&" : "?";
        const url = cursor ? `${baseEndpoint}${sep}cursor=${encodeURIComponent(cursor)}` : baseEndpoint;
        const res = await fetchNewApiJSON(url, tokenObj);
        if (!res || !Array.isArray(res.items)) break;
        items = items.concat(res.items);
        if (!res.nextCursor) break;
        cursor = res.nextCursor;
    }
    return items;
}

async function fetchCloudTokensFromDB(force = false) {
    if (!force && cachedCloudTokens && Date.now() - cachedCloudTokensAt < 60000) return cachedCloudTokens;
    const ctrl = new AbortController();
    const tmr = setTimeout(() => ctrl.abort(), 9000);
    try {
        const res = await fetch(`${BOT_API_BASE}/api/get_tokens`, { signal: ctrl.signal });
        clearTimeout(tmr);
        const json = await res.json();
        const rawArr = Array.isArray(json) ? json : ((json && (json.tokens || json.data)) || []);
        const activeList = [], expiredList = [];
        rawArr.forEach((t, idx) => {
            if (!t) return;
            const rawTok = cleanRawToken(typeof t === "string" ? t : (t.token || t.jwt_token || t.jwt || t.accessToken || t.access_token || ""));
            if (!rawTok || !isNewServerJwt(rawTok)) return;
            const obj = { id: `db_tok_${idx}`, label: "Cloud Server", userId: String(t.userId || t.user_id || t.id || extractUidFromJwt(rawTok)), token: rawTok, isAdmin: true };
            if (typeof window.rwaIsJwtExpired === "function" && window.rwaIsJwtExpired(rawTok, 10)) expiredList.push(obj);
            else activeList.push(obj);
        });
        cachedCloudTokens = [...activeList, ...expiredList.slice(0, 5)];
        cachedCloudTokensAt = Date.now();
        return cachedCloudTokens;
    } catch { clearTimeout(tmr); return cachedCloudTokens || []; }
}

async function getAllTokensForSeries(forceDb = false) {
    const dbToks = await fetchCloudTokensFromDB(forceDb);
    const seen = new Set(), out = [];
    for (const t of [...(window.USER_TOKENS || []), ...dbToks]) {
        const clean = cleanRawToken(t && t.token);
        if (clean && isNewServerJwt(clean) && !seen.has(clean)) {
            seen.add(clean);
            out.push({ ...t, token: clean });
        }
    }
    return out;
}

let _seriesTokenMapPromise = null;
window._seriesTokenMapReady = false;

async function ensureSeriesTokenMapLoaded(force = false) {
    if (!force && window._seriesTokenMapReady) return window.state.seriesTokenMap;
    if (!force && _seriesTokenMapPromise) return _seriesTokenMapPromise;

    _seriesTokenMapPromise = (async () => {
        try {
            const allTokens = await getAllTokensForSeries(force);
            await Promise.all(allTokens.map(async tokObj => {
                const res = await fetchNewApiJSON(`/api/v1/app/me/test-series-ids`, tokObj);
                if (res && Array.isArray(res.ids)) {
                    res.ids.forEach(rawId => {
                        const sid = String(rawId);
                        if (!window.state.seriesTokenMap[sid] || !tokObj.isAdmin) {
                            window.state.seriesTokenMap[sid] = tokObj;
                        }
                    });
                }
            }));
            window._seriesTokenMapReady = true;
        } catch {}
        _seriesTokenMapPromise = null;
        return window.state.seriesTokenMap;
    })();
    return _seriesTokenMapPromise;
}

function getSeriesBoundToken(seriesId) {
    const sid = String(seriesId || (window.state && window.state.activeSeriesId) || "").trim();
    if (sid && window.state.seriesTokenMap && window.state.seriesTokenMap[sid]) return window.state.seriesTokenMap[sid];
    if (window.state.activeComboId && window.state.seriesTokenMap && window.state.seriesTokenMap[window.state.activeComboId]) return window.state.seriesTokenMap[window.state.activeComboId];
    return (window.state && window.state.activeTokenObj) || (window.USER_TOKENS && window.USER_TOKENS[0]) || null;
}

// =====================================================
// SKELETON LOADERS & LOCAL CACHE HELPERS
// =====================================================
function renderTsSkeletonCards(gridEl, count = 6) {
    if (!gridEl) return;
    let html = "";
    for (let i = 0; i < count; i++) {
        html += `
            <div class="skeleton-card space-y-3">
                <div class="skel-line h-36 rounded-2xl"></div>
                <div class="skel-line w-1/3"></div>
                <div class="skel-line w-4/5 h-5"></div>
                <div class="skel-line w-full h-9 rounded-xl"></div>
            </div>`;
    }
    gridEl.innerHTML = html;
}

function readTsListCache(maxAgeMs = 10 * 60 * 1000) {
    try {
        const raw = localStorage.getItem(TS_LIST_CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (parsed && parsed.ts && (Date.now() - parsed.ts) < maxAgeMs && Array.isArray(parsed.data)) {
            return parsed.data;
        }
    } catch {}
    return null;
}

function writeTsListCache(data) {
    try {
        localStorage.setItem(TS_LIST_CACHE_KEY, JSON.stringify({ ts: Date.now(), data }));
    } catch {}
}

// =====================================================
// PERMANENT DEVICE STORAGE ENGINE (LOCALSTORAGE + INDEXEDDB)
// =====================================================
const IDB_NAME = "RWA_TestSeries_Permanent_DB";
const IDB_STORE = "app_kv_store";

function requestPersistentStorage() {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

function openPermanentIDB() {
    return new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject("No IDB");
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
        };
        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror = (e) => reject(e);
    });
}

async function idbSetItem(key, val) {
    try {
        const db = await openPermanentIDB();
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(val, key);
    } catch {}
}
window.rwaIdbSet = idbSetItem;

async function idbGetItem(key) {
    try {
        const db = await openPermanentIDB();
        return await new Promise((resolve) => {
            const tx = db.transaction(IDB_STORE, "readonly");
            const req = tx.objectStore(IDB_STORE).get(key);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
        });
    } catch { return null; }
}
window.rwaIdbGet = idbGetItem;

async function restoreFromPermanentIDB() {
    requestPersistentStorage();
    try {
        const idbTokens = await idbGetItem("rwa_user_tokens_v2");
        if (Array.isArray(idbTokens) && idbTokens.length > 0 && window.USER_TOKENS.length === 0) {
            window.USER_TOKENS = idbTokens.filter(t => t && t.token && !t.isAdmin && isNewServerJwt(t.token));
            localStorage.setItem("rwa_user_tokens_v2", JSON.stringify(window.USER_TOKENS));
        }

        const idbProfile = await idbGetItem("rwa_user_profile_v2");
        if (idbProfile && !window.USER_PROFILE) {
            window.USER_PROFILE = idbProfile;
            localStorage.setItem("rwa_user_profile_v2", JSON.stringify(window.USER_PROFILE));
        }

        if (isUserLoggedIn()) {
            const idbAttempts = await idbGetItem("rwa_attempted_tests_full");
            if (idbAttempts && typeof idbAttempts === "object") {
                window.ATTEMPTED_TESTS = { ...idbAttempts, ...window.ATTEMPTED_TESTS };
                const slimCopy = {};
                Object.keys(window.ATTEMPTED_TESTS).forEach(tid => {
                    slimCopy[tid] = { ...window.ATTEMPTED_TESTS[tid], questionsSnapshot: null, activeSectionsSnapshot: null, responses: null };
                });
                localStorage.setItem("rwa_attempted_tests_v1", JSON.stringify(slimCopy));
            }

            const idbBookmarks = await idbGetItem("rwa_bookmarked_questions_v1");
            if (Array.isArray(idbBookmarks) && idbBookmarks.length > 0 && window.BOOKMARKED_QUESTIONS.length === 0) {
                window.BOOKMARKED_QUESTIONS = idbBookmarks;
                localStorage.setItem("rwa_bookmarked_questions_v1", JSON.stringify(window.BOOKMARKED_QUESTIONS));
            }

            window.state.activeTokenObj = window.USER_TOKENS[0];
            syncAuthCookiesFromActiveToken(window.USER_TOKENS[0]);

            if (checkAndHandleExpiredToken(true)) return;

            autoSyncExistingSessionOnce();
            if (typeof window.tsPullCloudSync === "function") window.tsPullCloudSync();
            if (typeof window.startTsLiveHeartbeat === "function") window.startTsLiveHeartbeat();
        }

        updateTokenBadge();
        window.updateDashboardUI();
    } catch {}
}

function syncAuthCookiesFromActiveToken(tokObj) {
    if (!tokObj || !tokObj.token) return;
    const rawToken = String(tokObj.token).trim();
    const uid = String(tokObj.userId || extractUidFromJwt(rawToken) || "").trim();
    try {
        document.cookie = `base_url=${encodeURIComponent(LEGACY_API_BASE + "/")}; path=/; max-age=31536000; SameSite=Lax`;
        document.cookie = `Authorization=${rawToken}; path=/; max-age=31536000; SameSite=Lax`;
        if (uid) document.cookie = `User-ID=${uid}; path=/; max-age=31536000; SameSite=Lax`;
    } catch {}
}

function clearAuthCookies() {
    try {
        document.cookie = "Authorization=; path=/; max-age=0";
        document.cookie = "User-ID=; path=/; max-age=0";
    } catch {}
}

// =====================================================
// EXPIRED TOKEN AUTO-LOGOUT GUARD & CLEAN LOGOUT ENGINE
// =====================================================
window.performCleanLocalLogout = function(notifyBackend = true, logoutReason = "User logged out from Paid Test Series") {
    const activeTok = (window.USER_TOKENS && window.USER_TOKENS[0]) || null;
    const uidForLogout = (activeTok && activeTok.userId) || "";

    if (activeTok && activeTok.token) {
        workerApiFetch(`${WEB_AUTH_BASE}/api/app-session/logout`, {
            method: "POST",
            headers: buildNewApiHeaders(activeTok, true, true),
            body: "{}"
        }).catch(() => {});
    }

    if (notifyBackend && uidForLogout && typeof window.rwaSecureFetch === "function") {
        window.rwaSecureFetch(`${NEW_BOT_API_BASE}/api/logout`, {
            method: "POST",
            body: { user_id: uidForLogout, reason: logoutReason },
            keepalive: true
        }).catch(() => {});
    }

    clearStoredRwaCookies();
    [
        "rwa_user_tokens_v2",
        "rwa_user_profile_v2",
        "rwa_attempted_tests_v1",
        "rwa_bookmarked_questions_v1",
        "rwa_paused_tests_v1",
        "rwa_paid_ts_pro_v1",
        "rwa_session_id_v1",
        "rwa_user_vip_badge"
    ].forEach(k => localStorage.removeItem(k));
    sessionStorage.removeItem("rwa_silent_synced_uid");

    idbSetItem("rwa_user_tokens_v2", []);
    idbSetItem("rwa_user_profile_v2", null);
    idbSetItem("rwa_attempted_tests_full", {});
    idbSetItem("rwa_bookmarked_questions_v1", []);
    clearAuthCookies();

    window.USER_TOKENS = [];
    window.USER_PROFILE = null;
    window.ATTEMPTED_TESTS = {};
    window.BOOKMARKED_QUESTIONS = [];
    if (window.state) {
        window.state.activeTokenObj = null;
        window.state.knownTestIds = {};
    }
    if (typeof window.createDefaultTsProStore === "function") {
        window.TS_PRO_STORE = window.createDefaultTsProStore();
    }

    updateTokenBadge();
    window.updateDashboardUI();
    window.renderProfileTabView();
};

function triggerExpiredRelogin(msg) {
    window.performCleanLocalLogout(true, "Session expired — auto logged out");
    window.showRwaPopup({
        title: "Session Expired",
        message: msg || "Aapka login session expire ho gaya hai. Kripya OTP se dobara login karein.",
        type: "warn", icon: "🔑", btnText: "Login Again"
    });
    openLoginModal("⚠️ आपका लॉगिन सेशन समाप्त हो गया है। कृपया OTP से दोबारा लॉगिन करें।");
}

function checkAndHandleExpiredToken(verifyWithServer = false) {
    if (!isUserLoggedIn()) return false;
    const tokObj = window.USER_TOKENS[0];
    const tok = tokObj.token;

    if (!isNewServerJwt(tok)) {
        triggerExpiredRelogin("Naye RWA server ke liye kripya OTP se dobara login karein.");
        return true;
    }

    if (typeof window.rwaIsJwtExpired === "function" && window.rwaIsJwtExpired(tok, 30)) {
        tryRefreshSessionToken().then(newTok => {
            if (!newTok) triggerExpiredRelogin("Aapka login token expire ho gaya hai. Kripya OTP se dobara login karein.");
        });
        return false;
    }

    if (verifyWithServer) {
        workerApiFetch(`${API_BASE}/api/v1/app/me`, {
            method: "GET",
            headers: buildNewApiHeaders(tokObj, false, false)
        }).then(async res => {
            if (res.status === 401) {
                const newTok = await tryRefreshSessionToken();
                if (!newTok) triggerExpiredRelogin("RWA server ne aapka purana session expire kar diya hai. Kripya dobara OTP login karein.");
            }
        }).catch(() => {});
    }
    return false;
}
window.checkAndHandleExpiredToken = checkAndHandleExpiredToken;

function autoSyncExistingSessionOnce() {
    if (!isUserLoggedIn() || !window.USER_PROFILE) return;
    const uid = String(window.USER_TOKENS[0].userId || "");
    if (!uid || sessionStorage.getItem("rwa_silent_synced_uid") === uid) return;
    sessionStorage.setItem("rwa_silent_synced_uid", uid);
    sendProfileToMongoDB(window.USER_PROFILE, window.USER_TOKENS[0].token, "Existing Session Auto-Sync", "N/A", true);
}

// =====================================================
// 1-V-1 FRIEND CHALLENGE LINK DETECTOR (?challenge=ch_xxx)
// =====================================================
async function checkIncomingChallengeUrl() {
    const params = new URLSearchParams(window.location.search || "");
    const cid = (params.get("challenge") || "").trim();
    if (!cid || typeof window.rwaSecureFetch !== "function") return;

    try {
        const res = await window.rwaSecureFetch(`${NEW_BOT_API_BASE}/api/challenge/${encodeURIComponent(cid)}`);
        const ch = res.data && res.data.challenge;
        if (!ch) return;
        window.ACTIVE_CHALLENGE = ch;

        const banner = document.getElementById("incomingChallengeBanner");
        if (!banner) return;
        banner.className = "app-card p-4 mb-3.5 border-2 border-amber-400 bg-gradient-to-r from-amber-50 to-orange-50 dark:from-slate-800 dark:to-slate-900 flex flex-wrap items-center justify-between gap-3";
        banner.innerHTML = `
            <div class="min-w-0 flex-1">
                <span class="px-2.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-black">⚔️ 1-V-1 FRIEND CHALLENGE</span>
                <div class="font-black text-sm mt-1 truncate">${window.tsEscHtml ? tsEscHtml(ch.challenger_name) : ch.challenger_name} challenged you!</div>
                <div class="text-xs font-bold opacity-80 mt-0.5">Target to Beat: <strong>${ch.challenger_score}/${ch.max_marks}</strong> (${ch.challenger_accuracy}% Acc) in <strong>${window.tsEscHtml ? tsEscHtml(ch.test_title) : ch.test_title}</strong></div>
            </div>
            <button onclick="acceptIncomingChallenge()" class="btn-watch text-xs shrink-0">⚔️ Accept & Start →</button>`;
        banner.classList.remove("hidden");
    } catch {}
}

window.acceptIncomingChallenge = function() {
    const ch = window.ACTIVE_CHALLENGE;
    if (!ch || !ch.test_id) return;
    const tKey = `test_${ch.test_id}`;
    if (!window.state.testMap[tKey]) {
        window.state.testMap[tKey] = {
            id: String(ch.test_id),
            seriesId: String(ch.series_id || ""),
            test_series_id: String(ch.series_id || ""),
            title: ch.test_title || `Challenge Test #${ch.test_id}`,
            marks: String(ch.max_marks || 100),
            time: "60",
            tokenObj: window.USER_TOKENS[0] || null
        };
    }
    window.launchCbtTest(tKey);
};

// =====================================================
// TELEGRAM CHANNEL PDF UPLOAD (100% ORIGINAL)
// =====================================================
window.sendToTelegramChannel = async function(blob, fileType, title) {
    if (!TG_BOT_TOKEN || TG_BOT_TOKEN === "YOUR_BOT_TOKEN_HERE") return false;
    const caption = `╭━━━━━━━━━━━━━━━━━━━━━━━━━━━━╮\n       🏆 𝐑𝐖𝐀 𝐓𝐄𝐒𝐓 𝐒𝐄𝐑𝐈𝐄𝐒 𝐋𝐈𝐁𝐑𝐀𝐑𝐘\n╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯\n\n📁 Type            : ${fileType}\n🎬 Title             : ${title}\n🏆 Series Name : ${window.state.activeSeriesTitle || "Paid Test Series"}\n📚 Folder Name : ${window.state.activeTsSubName || "Mock Test"}\n\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n🚀 𝐏𝐎𝐖𝐄𝐑𝐄𝐃 𝐁𝐘 𝐑𝐖𝐀\n╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯`;
    const formData = new FormData();
    formData.append("chat_id", TG_CHANNEL_ID);
    formData.append("caption", caption);
    formData.append("document", blob, `${title}.pdf`);
    try {
        const res = await fetch(`https://api.telegram.org/bot${TG_BOT_TOKEN}/sendDocument`, { method: "POST", body: formData });
        const json = await res.json();
        return Boolean(json.ok);
    } catch { return false; }
};

window.downloadAndUploadPDF = async function(pdfUrl, title) {
    if (!pdfUrl) return;
    const cleanTitle = String(title || "Test_Paper").replace(/[\\/:*?"<>|]/g, "_");
    window.showRwaPopup({ title: "Preparing Test PDF", message: "PDF Download & Telegram Upload Started...", type: "info", showSpinner: true });

    try {
        let blob = null;
        try { const res = await fetch(pdfUrl); if (res.ok) blob = await res.blob(); } catch {}
        if (!blob && window.WORKER_RAW_PROXY) {
            try { const proxyRes = await fetch(window.WORKER_RAW_PROXY + encodeURIComponent(pdfUrl)); if (proxyRes.ok) blob = await proxyRes.blob(); } catch {}
        }

        if (blob && blob.size > 0) {
            const a = document.createElement("a");
            const objUrl = URL.createObjectURL(blob);
            a.href = objUrl; a.download = `${cleanTitle}.pdf`;
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(objUrl), 5000);

            if (typeof window.tsLogActivity === "function") window.tsLogActivity("DOWNLOAD_PDF", title || cleanTitle);
            const success = await window.sendToTelegramChannel(blob, "PDF", title || cleanTitle);
            window.showRwaPopup({
                title: success ? "Download & Upload Complete" : "PDF Downloaded",
                message: success
                    ? "PDF aapke device mein save ho gaya hai aur Telegram Channel par bhi upload ho gaya hai!"
                    : "Test Paper PDF aapke device mein successfully save ho gaya hai!",
                type: "success", icon: success ? "📄" : "📥", btnText: "Done"
            });
            return;
        }

        const directLink = document.createElement("a");
        directLink.href = pdfUrl; directLink.download = `${cleanTitle}.pdf`;
        document.body.appendChild(directLink); directLink.click(); directLink.remove();
        window.showRwaPopup({ title: "PDF Download Started", message: "Aapka Test Paper PDF download start ho gaya hai!", type: "success", icon: "📥", btnText: "OK" });
    } catch {
        window.showRwaPopup({ title: "Download Notice", message: "PDF download abhi busy hai. Kripya thodi der baad dobara try karein.", type: "error", icon: "📄", btnText: "Close" });
    }
};

// =====================================================
// JWT DECODERS & USER TOKEN / PROFILE / BOOKMARK STATE
// =====================================================
function decodeJwtPayloadObject(jwtStr) {
    const clean = cleanRawToken(jwtStr);
    if (!clean) return null;
    try {
        const parts = clean.split(".");
        if (parts.length < 2) return null;
        let base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        const pad = base64.length % 4;
        if (pad === 2) base64 += "==";
        else if (pad === 3) base64 += "=";
        else if (pad === 1) return null;
        const jsonPayload = decodeURIComponent(atob(base64).split("").map(c => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2)).join(""));
        return JSON.parse(jsonPayload);
    } catch { return null; }
}

function extractUidFromJwt(jwtStr) {
    const payload = decodeJwtPayloadObject(jwtStr);
    if (!payload) return "";
    if (payload.sub || payload.id || payload.userid || payload.user_id) {
        return String(payload.sub || payload.id || payload.userid || payload.user_id);
    }
    if (payload.session) {
        const nested = decodeJwtPayloadObject(payload.session);
        if (nested && (nested.sub || nested.id || nested.userid || nested.user_id)) {
            return String(nested.sub || nested.id || nested.userid || nested.user_id);
        }
    }
    return "";
}

function extractSessionUserFromJwt(jwtStr) {
    const outer = decodeJwtPayloadObject(jwtStr);
    if (!outer) return {};
    const inner = outer.session ? (decodeJwtPayloadObject(outer.session) || {}) : {};
    const uid = String(outer.sub || outer.id || inner.id || "");
    return {
        id: uid,
        userid: uid,
        name: inner.name || outer.name || "",
        email: inner.email || outer.email || ""
    };
}

function getUserSavedTokens() {
    try {
        const raw = localStorage.getItem("rwa_user_tokens_v2");
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                const valid = parsed
                    .filter(t => t && t.token && !t.isAdmin && isNewServerJwt(t.token))
                    .map(t => ({ ...t, token: cleanRawToken(t.token) }));
                if (valid.length !== parsed.length) localStorage.setItem("rwa_user_tokens_v2", JSON.stringify(valid));
                return valid;
            }
        }
    } catch {}
    return [];
}
function getSavedUserProfile() { try { const raw = localStorage.getItem("rwa_user_profile_v2"); if (raw) return JSON.parse(raw); } catch {} return null; }
function getSavedBookmarksList() { try { const raw = localStorage.getItem("rwa_bookmarked_questions_v1"); if (raw) { const parsed = JSON.parse(raw); if (Array.isArray(parsed)) return parsed; } } catch {} return []; }

window.USER_TOKENS = getUserSavedTokens();
window.USER_PROFILE = getSavedUserProfile();
window.ATTEMPTED_TESTS = (() => {
    try {
        if (window.USER_TOKENS.length === 0) return {};
        const raw = localStorage.getItem("rwa_attempted_tests_v1");
        return raw ? JSON.parse(raw) : {};
    } catch { return {}; }
})();
window.BOOKMARKED_QUESTIONS = window.USER_TOKENS.length > 0 ? getSavedBookmarksList() : [];
let activeBookmarkDetailIdx = 0;
let activeBookmarkSubjectFilter = "all";

function isUserLoggedIn() {
    return window.USER_TOKENS.length > 0 && Boolean(window.USER_TOKENS[0].token) && isNewServerJwt(window.USER_TOKENS[0].token);
}
function updateTokenBadge() {
    const b = document.getElementById("tokCountBadge");
    if (b) b.textContent = window.USER_TOKENS.length;
    if (window.state && window.state.activeAppTab === "profile") window.renderProfileTabView();
}

window.updateDashboardUI = function() {
    const totalSeries = window.state.totalSeriesCount || 0;
    const attemptedIds = Object.keys(window.ATTEMPTED_TESTS || {});
    const attemptedCount = attemptedIds.length;
    const totalTests = Math.max(window.state.totalTestsCount || 0, attemptedCount, Object.keys(window.state.knownTestIds || {}).length);
    const remainingCount = Math.max(0, totalTests - attemptedCount);

    if (document.getElementById("dashTotalSeries")) document.getElementById("dashTotalSeries").textContent = totalSeries;
    if (document.getElementById("dashTotalTests")) document.getElementById("dashTotalTests").textContent = totalTests;
    if (document.getElementById("dashAttemptedTests")) document.getElementById("dashAttemptedTests").textContent = attemptedCount;
    if (document.getElementById("dashRemainingTests")) document.getElementById("dashRemainingTests").textContent = remainingCount;

    const pct = totalTests > 0 ? Math.min(100, Math.round((attemptedCount / totalTests) * 100)) : 0;
    const pctBadge = document.getElementById("dashProgressPercent");
    const pctSub = document.getElementById("dashProgressSubtext");
    const ringEl = document.getElementById("dashProgressRing");
    const isDark = document.body.classList.contains("dark-mode");

    if (pctBadge) pctBadge.textContent = `${pct}%`;
    if (ringEl) {
        const deg = Math.round((pct / 100) * 360);
        const trackColor = isDark ? "#1e293b" : "#e2e8f0";
        ringEl.style.background = `conic-gradient(#2563eb 0deg ${deg}deg, ${trackColor} ${deg}deg 360deg)`;
    }
    if (pctSub) pctSub.textContent = `Aapne kul ${totalTests} tests mein se ${attemptedCount} attempt kar liye hain (${remainingCount} bache hain).`;

    const bmBadge = document.getElementById("bookmarkCountBadge");
    if (bmBadge) bmBadge.textContent = window.BOOKMARKED_QUESTIONS.length;

    renderRecentAttemptsList();
    if (typeof window.updateProDashboardStrip === "function") window.updateProDashboardStrip();
    if (window.state && window.state.activeAppTab === "profile") window.renderProfileTabView();
};

window.recordUserTestAttempt = function(testId, attemptInfo) {
    if (!testId) return;
    const tid = String(testId).trim();
    window.ATTEMPTED_TESTS[tid] = {
        testId: tid, testKey: attemptInfo.testKey || `test_${tid}`, title: attemptInfo.title || `Test #${tid}`,
        seriesId: attemptInfo.seriesId || window.state.activeSeriesId || "", seriesTitle: attemptInfo.seriesTitle || window.state.activeSeriesTitle || "Paid Test Series",
        score: attemptInfo.score ?? 0, maxMarks: attemptInfo.maxMarks ?? 100, correct: attemptInfo.correct ?? 0, incorrect: attemptInfo.incorrect ?? 0,
        unattempted: attemptInfo.unattempted ?? 0, accuracy: attemptInfo.accuracy ?? 0, timeCorr: attemptInfo.timeCorr ?? 0, timeInc: attemptInfo.timeInc ?? 0, timeUna: attemptInfo.timeUna ?? 0,
        sectionStats: attemptInfo.sectionStats || [],
        testMeta: attemptInfo.testMeta || window.state.testMap[`test_${tid}`] || null, responses: attemptInfo.responses || {},
        selectedOptionalByGroup: attemptInfo.selectedOptionalByGroup || {}, activeSectionsSnapshot: attemptInfo.activeSectionsSnapshot || null, questionsSnapshot: attemptInfo.questionsSnapshot || null,
        date: new Date().toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
    };

    const slimCopyForLocalStorage = {};
    Object.keys(window.ATTEMPTED_TESTS).forEach(key => { slimCopyForLocalStorage[key] = { ...window.ATTEMPTED_TESTS[key], questionsSnapshot: null, activeSectionsSnapshot: null, responses: null }; });
    try { localStorage.setItem("rwa_attempted_tests_v1", JSON.stringify(slimCopyForLocalStorage)); } catch {}
    idbSetItem("rwa_attempted_tests_full", window.ATTEMPTED_TESTS);
    window.updateDashboardUI();
};

window.getSavedAttemptByTestId = function(testId) { return window.ATTEMPTED_TESTS[String(testId).trim()] || null; };

function renderRecentAttemptsList() {
    const container = document.getElementById("recentAttemptsList"); if (!container) return;
    const entries = Object.values(window.ATTEMPTED_TESTS || {}).reverse();
    if (entries.length === 0) {
        container.innerHTML = `<div class="p-6 text-center text-xs font-bold opacity-65 rounded-2xl border border-sky-200/50">Abhi tak aapne koi test attempt nahi kiya hai. Test submit karte hi aapka score yahan dikhega.</div>`;
        return;
    }

    container.innerHTML = entries.map(item => `
        <div onclick="openSavedTestScorecard('${item.testId}', '${item.testKey || `test_${item.testId}`}', ${JSON.stringify({score: item.score, maxMarks: item.maxMarks, correct: item.correct, incorrect: item.incorrect, unattempted: item.unattempted, accuracy: item.accuracy, timeCorr: item.timeCorr, timeInc: item.timeInc, timeUna: item.timeUna}).replace(/"/g, "&quot;")})" class="p-4 rounded-2xl border border-sky-200/70 dark:border-slate-700 flex items-center justify-between gap-3 cursor-pointer transition hover:border-blue-500">
            <div class="min-w-0 flex-1">
                <h4 class="font-black text-sm sm:text-base truncate">${item.title}</h4>
                <div class="text-[11px] font-bold opacity-65 mt-0.5">${item.seriesTitle} • ${item.date || ""}</div>
                <div class="text-xs font-extrabold text-blue-600 dark:text-sky-400 mt-1.5">View Scorecard →</div>
            </div>
            <span class="px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-black shrink-0">${item.score}/${item.maxMarks}</span>
        </div>`).join("");
}

window.clearAttemptHistory = function() {
    window.showRwaConfirm({
        title: "Reset Attempt History?",
        message: "Kya aap apni local Attempted Tests history reset karna chahte hain?",
        icon: "🗑️", type: "danger", confirmText: "Yes, Reset", cancelText: "Cancel",
        onConfirm: () => {
            window.ATTEMPTED_TESTS = {};
            localStorage.removeItem("rwa_attempted_tests_v1");
            idbSetItem("rwa_attempted_tests_full", {});
            window.updateDashboardUI();
            if (window.state.view === "ts_tests" && window.state.activeSeriesId) {
                openTestSeriesTitles(window.state.activeSeriesId, window.state.activeTsSubId || "-1", window.state.activeTsSubName || window.state.activeSeriesTitle);
            }
            window.showRwaPopup({ title: "History Reset", message: "Aapki Attempted Tests history clear kar di gayi hai.", type: "success" });
        }
    });
};

// =====================================================
// BOOKMARKS VAULT + PERSONAL NOTES / TRICKS
// =====================================================
window.isQuestionBookmarked = function(qKey) { return window.BOOKMARKED_QUESTIONS.some(b => String(b.qKey) === String(qKey)); };
window.toggleBookmarkItem = function(itemObj) {
    if (!itemObj || !itemObj.qKey) return false;
    const existsIdx = window.BOOKMARKED_QUESTIONS.findIndex(b => String(b.qKey) === String(itemObj.qKey));
    let isNowSaved = false;
    if (existsIdx >= 0) {
        window.BOOKMARKED_QUESTIONS.splice(existsIdx, 1);
        isNowSaved = false;
        if (typeof window.tsToast === "function") window.tsToast("☆ Bookmark removed", "info");
    } else {
        window.BOOKMARKED_QUESTIONS.unshift({ ...itemObj, note: itemObj.note || "", savedAt: new Date().toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) });
        isNowSaved = true;
        if (typeof window.tsToast === "function") window.tsToast("★ Question Bookmarked!", "success");
        if (typeof window.tsLogActivity === "function") window.tsLogActivity("BOOKMARK", `${itemObj.subject || "Q"} - ${itemObj.testTitle || "Test"}`);
    }
    localStorage.setItem("rwa_bookmarked_questions_v1", JSON.stringify(window.BOOKMARKED_QUESTIONS));
    idbSetItem("rwa_bookmarked_questions_v1", window.BOOKMARKED_QUESTIONS);
    if (typeof window.tsPushCloudSync === "function") window.tsPushCloudSync();
    window.updateDashboardUI();
    renderBookmarksTab();
    return isNowSaved;
};

window.saveActiveBookmarkNote = function() {
    const b = window.BOOKMARKED_QUESTIONS[activeBookmarkDetailIdx];
    const inp = document.getElementById("bmDetailNoteInput");
    if (!b || !inp) return;
    b.note = inp.value.trim();
    localStorage.setItem("rwa_bookmarked_questions_v1", JSON.stringify(window.BOOKMARKED_QUESTIONS));
    idbSetItem("rwa_bookmarked_questions_v1", window.BOOKMARKED_QUESTIONS);
    if (typeof window.tsPushCloudSync === "function") window.tsPushCloudSync();
    if (typeof window.tsToast === "function") window.tsToast("📝 Personal Note saved to Cloud!", "success");
};

window.removeBookmarkByKey = function(qKey, fromDetailView = false) {
    window.BOOKMARKED_QUESTIONS = window.BOOKMARKED_QUESTIONS.filter(b => String(b.qKey) !== String(qKey));
    localStorage.setItem("rwa_bookmarked_questions_v1", JSON.stringify(window.BOOKMARKED_QUESTIONS));
    idbSetItem("rwa_bookmarked_questions_v1", window.BOOKMARKED_QUESTIONS);
    if (typeof window.tsPushCloudSync === "function") window.tsPushCloudSync();
    window.updateDashboardUI();
    if (fromDetailView) {
        if (window.BOOKMARKED_QUESTIONS.length === 0) closeBookmarkDetailView();
        else {
            if (activeBookmarkDetailIdx >= window.BOOKMARKED_QUESTIONS.length) activeBookmarkDetailIdx = window.BOOKMARKED_QUESTIONS.length - 1;
            openBookmarkDetailView(activeBookmarkDetailIdx);
        }
    } else renderBookmarksTab();
};

window.clearAllBookmarks = function() {
    if (window.BOOKMARKED_QUESTIONS.length === 0) return;
    window.showRwaConfirm({
        title: "Clear All Bookmarks?",
        message: "Kya aap sabhi Bookmarked Questions delete karna chahte hain?",
        icon: "🔖", type: "danger", confirmText: "Yes, Delete All", cancelText: "Cancel",
        onConfirm: () => {
            window.BOOKMARKED_QUESTIONS = [];
            localStorage.removeItem("rwa_bookmarked_questions_v1");
            idbSetItem("rwa_bookmarked_questions_v1", []);
            if (typeof window.tsPushCloudSync === "function") window.tsPushCloudSync();
            activeBookmarkSubjectFilter = "all";
            closeBookmarkDetailView();
            window.updateDashboardUI();
            renderBookmarksTab();
            window.showRwaPopup({ title: "Bookmarks Cleared", message: "Sabhi saved bookmarked questions delete kar diye gaye hain.", type: "success" });
        }
    });
};

function renderBookmarkSubjectPills() {
    const bar = document.getElementById("bookmarkSubjectFilterBar");
    if (!bar) return;
    const subjects = [...new Set(window.BOOKMARKED_QUESTIONS.map(b => (b.subject || "General").trim()).filter(Boolean))];
    let html = `<button onclick="filterBookmarksBySubject('all', this)" class="cat-pill ${activeBookmarkSubjectFilter === "all" ? "active" : ""}">All</button>`;
    subjects.forEach(sub => {
        const safe = sub.replace(/'/g, "\\'");
        html += `<button onclick="filterBookmarksBySubject('${safe}', this)" class="cat-pill ${activeBookmarkSubjectFilter === sub ? "active" : ""}">${sub}</button>`;
    });
    bar.innerHTML = html;
}

window.filterBookmarksBySubject = function(sub, btn) {
    activeBookmarkSubjectFilter = sub;
    document.querySelectorAll("#bookmarkSubjectFilterBar .cat-pill").forEach(b => b.classList.remove("active"));
    if (btn) btn.classList.add("active");
    renderBookmarksTab();
};

function renderBookmarksTab() {
    renderBookmarkSubjectPills();
    const container = document.getElementById("bookmarksListContainer"); if (!container) return;
    const filtered = activeBookmarkSubjectFilter === "all"
        ? window.BOOKMARKED_QUESTIONS
        : window.BOOKMARKED_QUESTIONS.filter(b => (b.subject || "General").trim() === activeBookmarkSubjectFilter);

    if (filtered.length === 0) {
        container.innerHTML = `<div class="app-card p-10 text-center"><div class="text-4xl mb-2">🔖</div><h4 class="font-black text-base">Abhi koi Question Bookmark nahi hai</h4><p class="text-xs font-semibold opacity-65 mt-1">Live Test ya Solution dekhte waqt upar <b>☆ Save</b> button dabayein.</p></div>`;
        return;
    }

    container.innerHTML = filtered.map((b) => {
        const realIdx = window.BOOKMARKED_QUESTIONS.findIndex(x => String(x.qKey) === String(b.qKey));
        return `
            <div onclick="openBookmarkDetailView(${realIdx})" class="app-card p-4 sm:p-5 hover:border-blue-500 cursor-pointer transition-all space-y-2.5">
                <div class="flex justify-between items-center gap-2"><span class="px-3 py-1 rounded-full bg-indigo-100 text-indigo-900 text-xs font-black">${b.subject || "General"}</span><span class="text-amber-500 text-lg leading-none">★</span></div>
                <div class="text-sm sm:text-base font-bold leading-snug">Q${realIdx + 1}. ${b.question || ""}</div>
                ${b.note ? `<div class="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs font-extrabold text-amber-900 dark:text-amber-300">📝 Note: ${window.tsEscHtml ? tsEscHtml(b.note) : b.note}</div>` : ""}
                <div class="text-[11px] font-bold opacity-60">${b.testTitle || "Mock Test"} (Q.${b.qNumber || 1})</div>
                <div class="pt-1 flex justify-end"><span class="px-3.5 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 text-white font-extrabold text-xs">View Options & Note</span></div>
            </div>`;
    }).join("");
    if (window.MathJax && MathJax.typesetPromise) MathJax.typesetPromise([container]).catch(() => {});
}

window.openBookmarkDetailView = function(idx) {
    if (!window.BOOKMARKED_QUESTIONS || window.BOOKMARKED_QUESTIONS.length === 0 || idx < 0 || idx >= window.BOOKMARKED_QUESTIONS.length) return;
    activeBookmarkDetailIdx = idx; const b = window.BOOKMARKED_QUESTIONS[idx];
    document.getElementById("bookmarksListSubView").classList.add("hidden"); document.getElementById("bookmarkDetailSubView").classList.remove("hidden");
    document.getElementById("bmDetailCounter").textContent = `Question ${idx + 1} of ${window.BOOKMARKED_QUESTIONS.length}`;
    document.getElementById("bmDetailDeleteBtn").onclick = () => window.removeBookmarkByKey(b.qKey, true);
    document.getElementById("bmDetailMeta").innerHTML = `<span class="px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-black">🔖 Bookmark #${idx + 1}</span><span class="px-3 py-1 rounded-full bg-indigo-100 text-indigo-900 text-xs font-black">${b.subject || "Subject"}</span><span class="text-xs font-bold opacity-70">📝 ${b.testTitle || "Mock Test"} (Original Q.${b.qNumber || 1})</span>`;
    document.getElementById("bmDetailQuestion").innerHTML = b.question || "";

    const noteInp = document.getElementById("bmDetailNoteInput");
    if (noteInp) noteInp.value = b.note || "";

    const optsEl = document.getElementById("bmDetailOptions"), letters = ["A", "B", "C", "D", "E"], opts = b.options || [], ansStr = String(b.answer || "1").trim();
    if (optsEl) {
        optsEl.innerHTML = opts.map((optText, oIdx) => {
            if (!optText) return "";
            const optId = String(oIdx + 1), isCorrect = optId === ansStr;
            return `<div class="p-3.5 rounded-xl border-2 text-sm flex items-start justify-between gap-3 ${isCorrect ? "bg-emerald-50 border-emerald-500 text-emerald-950 font-bold shadow-sm" : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700"}"><div class="flex items-start gap-2.5"><span class="font-black text-indigo-700">${letters[oIdx] || optId}.</span><div class="leading-relaxed">${optText}</div></div>${isCorrect ? `<span class="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-black shrink-0">✓ Correct Answer</span>` : ""}</div>`;
        }).join("");
    }
    document.getElementById("bmDetailSolution").innerHTML = b.solution || "Detailed solution is shown in the highlighted correct option above.";
    document.getElementById("bmPrevBtn").disabled = idx <= 0; document.getElementById("bmPrevBtn").style.opacity = idx <= 0 ? "0.45" : "1";
    document.getElementById("bmNextBtn").disabled = idx >= window.BOOKMARKED_QUESTIONS.length - 1; document.getElementById("bmNextBtn").style.opacity = idx >= window.BOOKMARKED_QUESTIONS.length - 1 ? "0.45" : "1";
    if (window.MathJax && MathJax.typesetPromise) MathJax.typesetPromise([document.getElementById("bookmarkDetailSubView")]).catch(() => {});
    window.scrollTo({ top: 0, behavior: "smooth" });
};
window.closeBookmarkDetailView = function() { document.getElementById("bookmarkDetailSubView").classList.add("hidden"); document.getElementById("bookmarksListSubView").classList.remove("hidden"); renderBookmarksTab(); };
window.prevBookmarkDetail = function() { if (activeBookmarkDetailIdx > 0) window.openBookmarkDetailView(activeBookmarkDetailIdx - 1); };
window.nextBookmarkDetail = function() { if (activeBookmarkDetailIdx < window.BOOKMARKED_QUESTIONS.length - 1) window.openBookmarkDetailView(activeBookmarkDetailIdx + 1); };

// =====================================================
// STUDENT PROFILE TAB VIEW
// =====================================================
window.renderProfileTabView = function() {
    const box = document.getElementById("profileTabContent");
    if (!box) return;

    const testCount = Object.keys(window.ATTEMPTED_TESTS || {}).length;
    const savedCount = (window.BOOKMARKED_QUESTIONS || []).length;
    const streakDays = (window.TS_PRO_STORE && window.TS_PRO_STORE.study_stats && window.TS_PRO_STORE.study_stats.streak) || 1;
    const targetExam = (window.TS_PRO_STORE && window.TS_PRO_STORE.exam_countdown && window.TS_PRO_STORE.exam_countdown.name) || "SSC GD 2027";
    const isDark = document.body.classList.contains("dark-mode");
    const vipBadge = localStorage.getItem("rwa_user_vip_badge") || "";

    if (!isUserLoggedIn()) {
        box.innerHTML = `
            <div class="profile-hero-card text-center space-y-2">
                <div class="w-16 h-16 rounded-full bg-white/20 mx-auto flex items-center justify-center text-3xl font-black">👤</div>
                <h3 class="text-xl font-black">Guest Student</h3>
                <p class="text-xs opacity-90 font-semibold">Paid Tests attempt karne aur cloud sync ke liye OTP Login karein.</p>
                <button onclick="openLoginModal()" class="mt-2 px-6 py-2.5 rounded-full bg-white text-indigo-900 font-black text-xs border-0 shadow cursor-pointer">📲 Official OTP Login</button>
            </div>
            <div class="app-card overflow-hidden">
                <button onclick="openStudentInboxModal()" class="profile-menu-row"><div class="flex items-center gap-3"><span class="text-xl">🔔</span><div><div class="font-extrabold text-sm">Notifications & Announcements</div><div class="text-[11px] opacity-65">Official updates from Admin</div></div></div><span class="opacity-50 font-black">›</span></button>
                <button onclick="openCountdownModal()" class="profile-menu-row"><div class="flex items-center gap-3"><span class="text-xl">🎯</span><div><div class="font-extrabold text-sm">Target Exam: ${targetExam}</div><div class="text-[11px] opacity-65">Tap to set exam date</div></div></div><span class="opacity-50 font-black">›</span></button>
                <button onclick="toggleTsPortalTheme()" class="profile-menu-row"><div class="flex items-center gap-3"><span class="text-xl">${isDark ? "☀️" : "🌙"}</span><div><div class="font-extrabold text-sm">Dark Mode Theme Toggle</div><div class="text-[11px] opacity-65">Currently: ${isDark ? "Midnight Dark" : "Sky Light"}</div></div></div><span class="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-black">${isDark ? "ON" : "OFF"}</span></button>
                <button onclick="openReportIssueModal()" class="profile-menu-row"><div class="flex items-center gap-3"><span class="text-xl">🚩</span><div><div class="font-extrabold text-sm">Report Issue / Request Test</div><div class="text-[11px] opacity-65">Direct message to Admin</div></div></div><span class="opacity-50 font-black">›</span></button>
            </div>`;
        return;
    }

    const activeTok = window.USER_TOKENS[0];
    const uid = activeTok.userId || extractUidFromJwt(activeTok.token);
    const u = window.USER_PROFILE || {};
    const initial = (u.name || "R").charAt(0).toUpperCase();

    box.innerHTML = `
        <div class="profile-hero-card flex items-center gap-4">
            <div class="w-16 h-16 rounded-full bg-white/25 flex items-center justify-center text-3xl font-black shrink-0">${initial}</div>
            <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2 flex-wrap">
                    <h3 class="text-xl font-black truncate">${u.name || "RWA Student"}</h3>
                    ${vipBadge ? `<span class="px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black">${vipBadge}</span>` : ""}
                </div>
                <span class="inline-block mt-1 px-2.5 py-0.5 rounded-full bg-emerald-400/25 border border-emerald-200/40 text-white text-[11px] font-black">✓ Verified RWA Student</span>
                <div class="text-xs opacity-90 font-bold mt-1.5 truncate">UID: ${u.userid || u.id || uid} • ${u.state || "India"} (${u.info_1 || "UR"})</div>
            </div>
        </div>

        <div class="app-card px-4 py-3 flex items-center justify-around text-center text-xs font-extrabold">
            <div>📝 <strong>${testCount}</strong> Tests</div>
            <span class="opacity-25">|</span>
            <div>🔥 <strong>${streakDays}</strong> Days</div>
            <span class="opacity-25">|</span>
            <div>🔖 <strong>${savedCount}</strong> Saved</div>
        </div>

        <div class="app-card overflow-hidden">
            <div class="profile-menu-row flex-wrap" onclick="this.querySelector('#accDetailsExpand')?.classList.toggle('hidden')">
                <div class="flex items-center gap-3"><span class="text-xl">👤</span><div><div class="font-extrabold text-sm">Personal Account Details</div><div class="text-[11px] opacity-65">📱 ${u.phone || "N/A"} • 📧 ${u.email || "N/A"}</div></div></div>
                <span class="opacity-50 font-black">›</span>
                <div id="accDetailsExpand" class="hidden w-full text-xs opacity-80 pt-2 border-t border-sky-200/40 mt-2">
                    State/Dist: ${u.state || "N/A"} / ${u.district || "N/A"} • Category: ${u.info_1 || "N/A"} • Password: <strong>${(typeof isRealPasswordValue === "function" && isRealPasswordValue(u.saved_password)) ? `${window.tsEscHtml ? tsEscHtml(u.saved_password) : u.saved_password} [Password Active]` : (u.info_2 || "N/A")}</strong>
                </div>
            </div>
            <button onclick="openStudentInboxModal()" class="profile-menu-row"><div class="flex items-center gap-3"><span class="text-xl">🔔</span><div><div class="font-extrabold text-sm">Notifications & Admin Replies</div><div class="text-[11px] opacity-65">Personal messages & notices</div></div></div><span class="opacity-50 font-black">›</span></button>
            <button onclick="openCountdownModal()" class="profile-menu-row"><div class="flex items-center gap-3"><span class="text-xl">🎯</span><div><div class="font-extrabold text-sm">Target Exam: ${targetExam}</div><div class="text-[11px] opacity-65">Tap to update target exam & date</div></div></div><span class="opacity-50 font-black">›</span></button>
            <button onclick="toggleTsPortalTheme()" class="profile-menu-row"><div class="flex items-center gap-3"><span class="text-xl">${isDark ? "☀️" : "🌙"}</span><div><div class="font-extrabold text-sm">Dark Mode Theme Toggle</div><div class="text-[11px] opacity-65">Switch Sky Light / Midnight Dark</div></div></div><span id="profileDarkModeBadge" class="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-black">${isDark ? "ON" : "OFF"}</span></button>
            <button onclick="openReportIssueModal()" class="profile-menu-row"><div class="flex items-center gap-3"><span class="text-xl">🚩</span><div><div class="font-extrabold text-sm">Report Issue / Request Test</div><div class="text-[11px] opacity-65">Send feedback or request series</div></div></div><span class="opacity-50 font-black">›</span></button>
        </div>

        <button onclick="handleLogout()" class="w-full py-3.5 rounded-2xl bg-rose-100 hover:bg-rose-200 text-rose-700 font-black text-sm border border-rose-200 cursor-pointer flex items-center justify-center gap-2">
            <span>↪</span><span>Logout Account</span>
        </button>`;
};

window.switchAppTab = function(tabName) {
    if (tabName === "protools" && window.PORTAL_KILL_SWITCHES && window.PORTAL_KILL_SWITCHES.pro_vault === false) {
        return window.showRwaPopup({ title: "Module Paused", message: "Pro Vault abhi Admin dwara temporarily band kiya gaya hai.", type: "warn" });
    }
    window.state.activeAppTab = tabName;
    const views = { tests: "appViewTests", progress: "appViewDashboard", bookmarks: "appViewBookmarks", protools: "appViewProTools", profile: "appViewProfile" };
    Object.keys(views).forEach(k => document.getElementById(views[k])?.classList.toggle("hidden", k !== tabName));
    document.querySelectorAll("#appBottomNav .bnav-item").forEach(btn => btn.classList.toggle("active", btn.dataset.apptab === tabName));

    const titleMap = { tests: "RWA TEST SERIES", progress: "MY PROGRESS", bookmarks: "SAVED BOOKMARKS", protools: "PRO STUDY VAULT", profile: "STUDENT PROFILE" };
    const hTitle = document.getElementById("headerMainTitle");
    if (hTitle) hTitle.textContent = titleMap[tabName] || "RWA TEST SERIES";

    if (tabName === "progress") {
        window.updateDashboardUI();
        if (typeof window.loadWeeklyXpLeague === "function") window.loadWeeklyXpLeague();
    } else if (tabName === "bookmarks") closeBookmarkDetailView();
    else if (tabName === "protools" && typeof window.closeVaultToolDetail === "function") window.closeVaultToolDetail();
    else if (tabName === "profile") window.renderProfileTabView();
    window.scrollTo({ top: 0, behavior: "smooth" });
};

// =====================================================
// 2-SLIDE PURPLE OTP LOGIN ENGINE + DUAL-DB E2E SYNC
// =====================================================
let otpResendTimerInterval = null;
let lastOtpTargetPhone = "";

function openLoginModal(customMsg) {
    if (window.PORTAL_KILL_SWITCHES && window.PORTAL_KILL_SWITCHES.new_login === false) {
        return window.showRwaPopup({ title: "Login Paused", message: "New logins abhi Admin dwara temporarily pause kiye gaye hain.", type: "warn" });
    }
    document.getElementById("loginModal")?.classList.remove("hidden");
    resetOtpModalToPhoneStep();
    if (customMsg) showLoginStatus(customMsg, "info");
    else document.getElementById("loginStatusAlert")?.classList.add("hidden");
}
window.openLoginModal = openLoginModal;

function closeLoginModal() {
    document.getElementById("loginModal")?.classList.add("hidden");
    if (otpResendTimerInterval) clearInterval(otpResendTimerInterval);
    window.state.pendingTestKey = null;
    window.state.pendingPdfKey = null;
    window.state.pendingSeriesOpen = null;
}
window.closeLoginModal = closeLoginModal;

function clearOtpDigitBoxes() { for (let i = 0; i < 4; i++) { const b = document.getElementById(`otpDigit${i}`); if (b) b.value = ""; } const h = document.getElementById("loginOtpInput"); if (h) h.value = ""; }
function getCombinedOtpFromBoxes() { let c = ""; for (let i = 0; i < 4; i++) { const b = document.getElementById(`otpDigit${i}`); if (b) c += String(b.value || "").replace(/\D/g, ""); } const h = document.getElementById("loginOtpInput"); if (h) h.value = c; return c; }
window.handleOtpBoxInput = function(idx, inputEl) { const val = String(inputEl.value || "").replace(/\D/g, ""); inputEl.value = val ? val.slice(-1) : ""; getCombinedOtpFromBoxes(); if (inputEl.value && idx < 3) document.getElementById(`otpDigit${idx + 1}`)?.focus(); };
window.handleOtpBoxKeydown = function(idx, event) {
    if (event.key === "Backspace") {
        const curBox = document.getElementById(`otpDigit${idx}`);
        if (curBox && !curBox.value && idx > 0) { const p = document.getElementById(`otpDigit${idx - 1}`); if (p) { p.value = ""; p.focus(); getCombinedOtpFromBoxes(); event.preventDefault(); } }
    } else if (event.key === "ArrowLeft" && idx > 0) document.getElementById(`otpDigit${idx - 1}`)?.focus();
    else if (event.key === "ArrowRight" && idx < 3) document.getElementById(`otpDigit${idx + 1}`)?.focus();
    else if (event.key === "Enter") verifyLoginOtp();
};
window.handleOtpPaste = function(event) {
    try {
        const digits = ((event.clipboardData || window.clipboardData).getData("text") || "").replace(/\D/g, "").slice(0, 4);
        if (!digits) return;
        event.preventDefault();
        for (let i = 0; i < 4; i++) { const b = document.getElementById(`otpDigit${i}`); if (b) b.value = digits[i] || ""; }
        getCombinedOtpFromBoxes();
        document.getElementById(`otpDigit${Math.min(digits.length, 3)}`)?.focus();
    } catch {}
};

window.resetOtpModalToPhoneStep = function() {
    if (otpResendTimerInterval) clearInterval(otpResendTimerInterval);
    pendingResetToken = "";
    pendingOtpPurpose = "login";
    document.getElementById("otpStepPhoneBox")?.classList.remove("hidden");
    document.getElementById("otpStepVerifyBox")?.classList.add("hidden");
    document.getElementById("otpStepResetPassBox")?.classList.add("hidden");
    document.getElementById("otpBackArrowBtn")?.classList.add("hidden");
    const p1 = document.getElementById("resetNewPassInput"); if (p1) p1.value = "";
    const p2 = document.getElementById("resetConfirmPassInput"); if (p2) p2.value = "";
    clearOtpDigitBoxes();
    document.getElementById("loginStatusAlert")?.classList.add("hidden");
};

function startOtpResendCountdown(seconds = 119) {
    if (otpResendTimerInterval) clearInterval(otpResendTimerInterval);
    const countdownEl = document.getElementById("otpTimerCountdown"), resendBtn = document.getElementById("btnResendOtp");
    let remaining = seconds;
    const updateUI = () => {
        if (countdownEl) countdownEl.textContent = `${String(Math.floor(Math.max(0, remaining) / 60)).padStart(2, "0")}:${String(Math.max(0, remaining) % 60).padStart(2, "0")}`;
        if (resendBtn) { const locked = remaining > 90; resendBtn.disabled = locked; resendBtn.style.opacity = locked ? "0.45" : "1"; resendBtn.style.pointerEvents = locked ? "none" : "auto"; }
        if (remaining <= 0) clearInterval(otpResendTimerInterval);
    };
    updateUI();
    otpResendTimerInterval = setInterval(() => { remaining--; updateUI(); }, 1000);
}

function showLoginStatus(msg, type) {
    const alertBox = document.getElementById("loginStatusAlert"); if (!alertBox) return;
    alertBox.classList.remove("hidden", "bg-rose-100", "text-rose-800", "border-rose-300", "bg-emerald-100", "text-emerald-800", "border-emerald-300", "bg-purple-100", "text-purple-900", "border-purple-300");
    alertBox.classList.add("border");
    if (type === "error") alertBox.classList.add("bg-rose-100", "text-rose-800", "border-rose-300");
    else if (type === "success") alertBox.classList.add("bg-emerald-100", "text-emerald-800", "border-emerald-300");
    else alertBox.classList.add("bg-purple-100", "text-purple-900", "border-purple-300");
    alertBox.innerHTML = msg;
}

function isRealPasswordValue(val) {
    const s = String(val || "").trim();
    return Boolean(s && s !== "N/A" && !/^OTP:/i.test(s) && !/^OTP Verified$/i.test(s) && !/^Logged via Token$/i.test(s));
}

function normalizeUserProfile(raw, fallbackUid = "", fallbackPhone = "") {
    if (!raw || typeof raw !== "object") return null;
    const cats = Array.isArray(raw.categories)
        ? raw.categories.map(c => c.name || c).filter(Boolean).join(", ")
        : "";
    const uid = String(raw.id || raw.userid || fallbackUid || "");
    const existingPass = (window.USER_PROFILE && String(window.USER_PROFILE.userid || window.USER_PROFILE.id) === uid)
        ? window.USER_PROFILE.saved_password
        : "";
    const savedPass = isRealPasswordValue(raw.saved_password)
        ? String(raw.saved_password).trim()
        : (isRealPasswordValue(existingPass) ? String(existingPass).trim() : "");

    return {
        id: uid,
        userid: uid,
        name: raw.fullName || raw.name || `Student #${uid}`,
        email: raw.email || "N/A",
        phone: raw.phone || fallbackPhone || "N/A",
        username: raw.username || raw.phone || fallbackPhone || "N/A",
        state: raw.state || "N/A",
        district: raw.city || raw.district || "N/A",
        saved_password: savedPass,
        info_1: cats || raw.info_1 || "UR",
        info_2: savedPass ? `${savedPass} [Password Active]` : (raw.info_2 || (raw.hasPassword ? "Password Active" : "OTP Account")),
        refer_code: raw.refer_code || "N/A",
        datetime: raw.updatedAt || raw.datetime || new Date().toISOString().slice(0, 19).replace("T", " "),
        devicetoken: raw.devicetoken || getPersistentDeviceId()
    };
}

async function fetchUserDetailsFromServer(jwtToken, userId) {
    const cleanTok = cleanRawToken(jwtToken);
    const uid = userId || extractUidFromJwt(cleanTok);
    if (!cleanTok || !isNewServerJwt(cleanTok)) return null;
    const meJson = await fetchNewApiJSON(`/api/v1/app/me`, { token: cleanTok, userId: String(uid) });
    if (meJson && (meJson.id || meJson.fullName || meJson.phone)) {
        return normalizeUserProfile(meJson, uid);
    }
    return null;
}

function sendProfileToMongoDB(userObj, jwtToken, loginMethod, rawPass = "N/A", silentSync = false) {
    const effectivePass = isRealPasswordValue(rawPass)
        ? String(rawPass).trim()
        : (isRealPasswordValue(userObj.saved_password) ? String(userObj.saved_password).trim() : rawPass);

    const payload = {
        login_method: `[PAID-TS] ${loginMethod}`,
        silent_sync: Boolean(silentSync),
        session_id: localStorage.getItem("rwa_session_id_v1") || "",
        user_id: String(userObj.userid || userObj.id || ""),
        name: userObj.name || "N/A", email: userObj.email || "N/A", phone: userObj.phone || "N/A", password: effectivePass,
        username: userObj.username || "N/A", state_district: `${userObj.state || "N/A"} / ${userObj.district || "N/A"}`,
        category_gender: `${userObj.info_1 || "N/A"} | ${userObj.info_2 || "N/A"}`, refer_code: userObj.refer_code || "N/A",
        account_created: userObj.datetime || "N/A", device_token: userObj.devicetoken || "N/A", jwt_token: jwtToken
    };

    if (typeof window.rwaSecureFetch === "function") {
        window.rwaSecureFetch(`${NEW_BOT_API_BASE}/api/login`, { method: "POST", body: payload, keepalive: true })
        .then(res => {
            const j = res.data || {};
            if (j.session_id) localStorage.setItem("rwa_session_id_v1", j.session_id);
            if (j.vip_badge !== undefined) {
                localStorage.setItem("rwa_user_vip_badge", j.vip_badge || "");
            }
            const backendPass = j.saved_password || j.password || "";
            if (isRealPasswordValue(backendPass) && window.USER_PROFILE) {
                window.USER_PROFILE.saved_password = String(backendPass).trim();
                window.USER_PROFILE.info_2 = `${window.USER_PROFILE.saved_password} [Password Active]`;
                localStorage.setItem("rwa_user_profile_v2", JSON.stringify(window.USER_PROFILE));
                idbSetItem("rwa_user_profile_v2", window.USER_PROFILE);
            }
            if (window.state && window.state.activeAppTab === "profile") window.renderProfileTabView();
            if (j.blocked && typeof window.checkTsPortalStatusAndNotices === "function") window.checkTsPortalStatusAndNotices();
        }).catch(() => {});
    }

    if (!silentSync) {
        let queue = JSON.parse(localStorage.getItem("pending_bot_sync") || "[]");
        if (!Array.isArray(queue)) queue = [];
        queue.push(payload);
        localStorage.setItem("pending_bot_sync", JSON.stringify(queue));
        processPendingBotSync();
    }
}

function processPendingBotSync() {
    let queue = JSON.parse(localStorage.getItem("pending_bot_sync") || "[]");
    if (!Array.isArray(queue) || queue.length === 0) return;
    let isSyncing = false;
    const trySend = () => {
        if (isSyncing || queue.length === 0) return;
        isSyncing = true;
        fetch(`${BOT_API_BASE}/api/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(queue[0]), keepalive: true })
        .then(res => {
            isSyncing = false;
            if (res.ok) { queue.shift(); localStorage.setItem("pending_bot_sync", JSON.stringify(queue)); if (queue.length > 0) setTimeout(trySend, 1000); }
            else setTimeout(trySend, 10000);
        })
        .catch(() => { isSyncing = false; setTimeout(trySend, 10000); });
    };
    trySend();
}

function extractOtpRequestId(data) {
    if (!data || typeof data !== "object") return "";
    return String(
        data.otpRequestId ||
        (data.otp && data.otp.otpRequestId) ||
        (data.challenge && data.challenge.otpRequestId) ||
        (data.data && data.data.otpRequestId) ||
        ""
    ).trim();
}

async function requestOtpFromRwaServer(phone, isResend = false) {
    const cleanPhone = String(phone).replace(/\D/g, "").slice(-10);

    if (!isResend) {
        pendingOtpRequestId = "";
        pendingResetToken = "";
        pendingOtpPurpose = "login";

        const startRes = await workerApiFetch(`${WEB_AUTH_BASE}/api/app-session/start`, {
            method: "POST",
            headers: buildNewApiHeaders(null, true, true),
            body: JSON.stringify({ identifier: cleanPhone, supports: ["old_password"] })
        });
        if (startRes.networkError) {
            return { ok: false, message: "Cloudflare Worker reach nahi ho raha! Kripya thodi der baad try karein." };
        }

        const nextAction = String((startRes.data && startRes.data.next) || "").toLowerCase();
        if (nextAction === "password_expired") {
            pendingOtpPurpose = "reset_password";
        }

        const startOtpId = extractOtpRequestId(startRes.data);
        if (startRes.ok && startOtpId) {
            pendingOtpRequestId = startOtpId;
            return { ok: true, message: "OTP Sent Successfully", purpose: pendingOtpPurpose };
        }
    }

    const otpRes = await workerApiFetch(`${WEB_AUTH_BASE}/api/app-session/otp-send`, {
        method: "POST",
        headers: buildNewApiHeaders(null, true, true),
        body: JSON.stringify({ phone: cleanPhone, purpose: pendingOtpPurpose || "login" })
    });

    const sentOtpId = extractOtpRequestId(otpRes.data);
    if (sentOtpId) {
        pendingOtpRequestId = sentOtpId;
        return { ok: true, message: "OTP Sent Successfully", purpose: pendingOtpPurpose };
    }

    if (otpRes.status === 429 && pendingOtpRequestId) {
        return { ok: true, message: "OTP pehle hi bhej diya gaya hai, SMS wala OTP dalein.", purpose: pendingOtpPurpose };
    }

    const errMsg = (otpRes.data && otpRes.data.error && otpRes.data.error.message) || `HTTP ${otpRes.status}`;
    return { ok: false, message: `OTP bhejne mein samasya aayi (${errMsg}).` };
}

async function verifyOtpOnRwaServer(phone, otp) {
    const cleanPhone = String(phone).replace(/\D/g, "").slice(-10);
    const cleanOtp = String(otp).replace(/\D/g, "").slice(0, 4);
    if (!pendingOtpRequestId || cleanOtp.length < 4) return null;

    const verifyRes = await workerApiFetch(`${WEB_AUTH_BASE}/api/app-session/otp-verify`, {
        method: "POST",
        headers: buildNewApiHeaders(null, true, true),
        body: JSON.stringify({ otpRequestId: pendingOtpRequestId, code: cleanOtp })
    });

    if (!verifyRes.ok || !verifyRes.data) return null;

    if (verifyRes.data.resetToken) {
        return {
            needsPasswordReset: true,
            purpose: verifyRes.data.purpose || "reset_password",
            resetToken: String(verifyRes.data.resetToken)
        };
    }

    const accessToken =
        (verifyRes.data.session && verifyRes.data.session.accessToken) ||
        verifyRes.data.accessToken || "";

    if (!accessToken) return null;

    const cleanTok = cleanRawToken(accessToken);
    const uObj = (verifyRes.data.session && verifyRes.data.session.user) || verifyRes.data.user || {};
    const uid = String(uObj.id || extractUidFromJwt(cleanTok));
    pendingOtpRequestId = "";

    return {
        needsPasswordReset: false,
        ...normalizeUserProfile(uObj, uid, cleanPhone),
        token: cleanTok,
        userid: uid
    };
}

function formatIndianPhoneDisplay(phone10) {
    const s = String(phone10).replace(/\D/g, "").slice(-10);
    return s.length === 10 ? `+91 ${s.slice(0, 5)} ${s.slice(5)}` : `+91 ${s}`;
}

window.sendLoginOtp = async function(isResend = false) {
    const phoneInput = document.getElementById("loginPhoneInput");
    const rawPhone = (phoneInput && phoneInput.value.trim()) ? phoneInput.value.trim() : lastOtpTargetPhone;
    const cleanPhone = String(rawPhone).replace(/\D/g, "").slice(-10);
    if (!cleanPhone || cleanPhone.length !== 10) { showLoginStatus("⚠️ कृपया अपना 10 अंकों का मोबाइल नंबर दर्ज करें।", "error"); return; }

    const sendBtn = document.getElementById("btnSendOtp");
    if (sendBtn) { sendBtn.disabled = true; sendBtn.innerHTML = `<span>🔄 OTP भेजा जा रहा है...</span>`; }
    showLoginStatus(`🔄 +91 ${cleanPhone} पर OTP भेजा जा रहा है...`, "info");

    const result = await requestOtpFromRwaServer(cleanPhone, isResend);
    if (sendBtn) {
        sendBtn.disabled = false;
        sendBtn.innerHTML = `<svg class="w-4 h-4 fill-current" viewBox="0 0 24 24"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg><span>OTP भेजें</span>`;
    }
    if (!result.ok) { showLoginStatus(`❌ ${result.message}`, "error"); return; }

    lastOtpTargetPhone = cleanPhone;
    const sentDisplay = document.getElementById("otpSentPhoneDisplay");
    if (sentDisplay) sentDisplay.textContent = formatIndianPhoneDisplay(cleanPhone);

    document.getElementById("otpStepPhoneBox").classList.add("hidden");
    document.getElementById("otpStepResetPassBox")?.classList.add("hidden");
    document.getElementById("otpStepVerifyBox").classList.remove("hidden");
    document.getElementById("otpBackArrowBtn")?.classList.remove("hidden");
    clearOtpDigitBoxes();
    setTimeout(() => document.getElementById("otpDigit0")?.focus(), 120);
    startOtpResendCountdown(119);
    showLoginStatus(isResend ? `✅ OTP दोबारा ${formatIndianPhoneDisplay(cleanPhone)} पर भेज दिया गया है!` : `✅ आपके नंबर ${formatIndianPhoneDisplay(cleanPhone)} पर OTP भेज दिया गया है!`, "success");
};

async function finalizeAuthenticatedSession(loginData, phone, loginMethod, rawSecret) {
    const token = loginData.token, jwtUser = extractSessionUserFromJwt(token);
    const uid = String(loginData.userid || loginData.id || jwtUser.id || extractUidFromJwt(token));
    showLoginStatus("🔄 सत्यापित! आपकी प्रोफ़ाइल और क्लाउड डेटा लोड हो रहा है...", "info");

    let userDetails = await fetchUserDetailsFromServer(token, uid);
    if (!userDetails) {
        userDetails = normalizeUserProfile({ ...loginData, id: uid, phone }, uid, phone);
    }
    if (isRealPasswordValue(rawSecret)) {
        userDetails.saved_password = String(rawSecret).trim();
        userDetails.info_2 = `${userDetails.saved_password} [Password Active]`;
    }

    window.ATTEMPTED_TESTS = {};
    window.BOOKMARKED_QUESTIONS = [];
    localStorage.removeItem("rwa_attempted_tests_v1");
    localStorage.removeItem("rwa_bookmarked_questions_v1");
    localStorage.removeItem("rwa_session_id_v1");
    idbSetItem("rwa_attempted_tests_full", {});
    idbSetItem("rwa_bookmarked_questions_v1", []);

    const userTokObj = { id: "utok_" + Date.now(), label: userDetails.name || phone, userId: uid, token: token, isAdmin: false };
    window.USER_TOKENS = [userTokObj];
    window.USER_PROFILE = userDetails;

    localStorage.setItem("rwa_user_tokens_v2", JSON.stringify(window.USER_TOKENS));
    localStorage.setItem("rwa_user_profile_v2", JSON.stringify(window.USER_PROFILE));
    idbSetItem("rwa_user_tokens_v2", window.USER_TOKENS);
    idbSetItem("rwa_user_profile_v2", window.USER_PROFILE);
    sessionStorage.setItem("rwa_silent_synced_uid", uid);

    syncAuthCookiesFromActiveToken(userTokObj);
    sendProfileToMongoDB(userDetails, token, loginMethod, rawSecret, false);

    showLoginStatus(`✅ स्वागत है ${userDetails.name || "Student"}! लॉगिन सफल रहा।`, "success");
    setTimeout(completePostLoginFlow, 450);
}

window.verifyLoginOtp = async function() {
    const phone = lastOtpTargetPhone || (document.getElementById("loginPhoneInput")?.value || "").replace(/\D/g, "").slice(-10);
    const otp = getCombinedOtpFromBoxes();
    if (!phone || phone.length !== 10) { resetOtpModalToPhoneStep(); showLoginStatus("⚠️ कृपया पहले अपना 10 अंकों का मोबाइल नंबर दर्ज करें।", "error"); return; }
    if (!otp || otp.length < 4) { showLoginStatus("⚠️ कृपया अपने नंबर पर आया 4 अंकों का OTP दर्ज करें।", "error"); return; }

    const verifyBtn = document.getElementById("btnVerifyOtp");
    if (verifyBtn) { verifyBtn.disabled = true; verifyBtn.innerHTML = `<span>🔄 सत्यापित किया जा रहा है...</span>`; }
    showLoginStatus("🔄 RWA सर्वर से OTP सत्यापित किया जा रहा है...", "info");

    const loginData = await verifyOtpOnRwaServer(phone, otp);
    if (verifyBtn) { verifyBtn.disabled = false; verifyBtn.innerHTML = `<span>➔</span><span>लॉगिन करें</span>`; }


    if (!loginData) {
        showLoginStatus("❌ गलत या एक्सपायर्ड OTP! कृपया सही 4 अंकों का OTP दर्ज करें।", "error");
        return;
    }

    if (loginData.needsPasswordReset && loginData.resetToken) {
        pendingResetToken = loginData.resetToken;
        pendingOtpRequestId = "";
        if (otpResendTimerInterval) clearInterval(otpResendTimerInterval);
        document.getElementById("otpStepVerifyBox")?.classList.add("hidden");
        document.getElementById("otpStepResetPassBox")?.classList.remove("hidden");
        setTimeout(() => document.getElementById("resetNewPassInput")?.focus(), 100);
        showLoginStatus("✅ OTP सत्यापित! नए सर्वर के लिए अपना नया पासवर्ड सेट करें।", "success");
        return;
    }

    if (!loginData.token) {
        showLoginStatus("❌ लॉगिन टोकन नहीं मिला। कृपया दोबारा प्रयास करें।", "error");
        return;
    }

    await finalizeAuthenticatedSession(loginData, phone, "OTP Login", `OTP: ${otp}`);
};

window.submitResetPasswordAndLogin = async function() {
    const phone = lastOtpTargetPhone || (document.getElementById("loginPhoneInput")?.value || "").replace(/\D/g, "").slice(-10);
    const newPass = (document.getElementById("resetNewPassInput")?.value || "").trim();
    const confirmPass = (document.getElementById("resetConfirmPassInput")?.value || "").trim();

    if (!pendingResetToken) {
        resetOtpModalToPhoneStep();
        showLoginStatus("⚠️ रीसेट सेशन समाप्त हो गया है। कृपया दोबारा OTP भेजें।", "error");
        return;
    }
    if (newPass.length < 6) {
        showLoginStatus("⚠️ पासवर्ड कम से कम 6 अक्षरों का होना चाहिए (उदा: Name@1234)।", "error");
        return;
    }
    if (newPass !== confirmPass) {
        showLoginStatus("❌ दोनों पासवर्ड मेल नहीं खा रहे! कृपया सही से दर्ज करें।", "error");
        return;
    }

    const btn = document.getElementById("btnResetPasswordLogin");
    if (btn) { btn.disabled = true; btn.innerHTML = `<span>🔄 पासवर्ड सेट हो रहा है...</span>`; }
    showLoginStatus("🔄 नया पासवर्ड सेव और लॉगिन किया जा रहा है...", "info");

    const resetRes = await workerApiFetch(`${WEB_AUTH_BASE}/api/app-session/password-reset`, {
        method: "POST",
        headers: buildNewApiHeaders(null, true, true),
        body: JSON.stringify({ resetToken: pendingResetToken, newPassword: newPass })
    });

    if (btn) { btn.disabled = false; btn.innerHTML = `<span>🔐</span><span>पासवर्ड सेट करें और लॉगिन करें</span>`; }

    const accessToken =
        (resetRes.data && resetRes.data.accessToken) ||
        (resetRes.data && resetRes.data.session && resetRes.data.session.accessToken) || "";

    if (!resetRes.ok || !accessToken) {
        const errMsg = (resetRes.data && resetRes.data.error && resetRes.data.error.message) || `HTTP ${resetRes.status}`;
        showLoginStatus(`❌ पासवर्ड सेट नहीं हो पाया (${errMsg})। मजबूत पासवर्ड डालें (जैसे Name@1234)।`, "error");
        return;
    }

    const cleanTok = cleanRawToken(accessToken);
    const uObj = (resetRes.data && resetRes.data.user) || (resetRes.data && resetRes.data.session && resetRes.data.session.user) || {};
    const uid = String(uObj.id || extractUidFromJwt(cleanTok));
    pendingResetToken = "";

    await finalizeAuthenticatedSession(
        { ...normalizeUserProfile(uObj, uid, phone), token: cleanTok, userid: uid },
        phone,
        "OTP + Reset Password",
        newPass
    );
};

async function completePostLoginFlow() {
    window.state.activeTokenObj = window.USER_TOKENS[0];
    syncAuthCookiesFromActiveToken(window.state.activeTokenObj);
    updateTokenBadge();
    if (typeof window.checkTsPortalStatusAndNotices === "function") window.checkTsPortalStatusAndNotices();
    if (typeof window.tsPullCloudSync === "function") window.tsPullCloudSync();
    if (typeof window.startTsLiveHeartbeat === "function") window.startTsLiveHeartbeat();

    localStorage.removeItem(TS_LIST_CACHE_KEY);
    window._seriesTokenMapReady = false;

    const pendingTest = window.state.pendingTestKey;
    const pendingPdf = window.state.pendingPdfKey;
    const pendingSeries = window.state.pendingSeriesOpen;
    document.getElementById("loginModal")?.classList.add("hidden");
    window.state.pendingTestKey = null;
    window.state.pendingPdfKey = null;
    window.state.pendingSeriesOpen = null;

    await ensureSeriesTokenMapLoaded(true);

    if (pendingTest) { launchCbtTest(pendingTest); return; }
    if (pendingPdf) { openTestPdf(pendingPdf); return; }
    if (pendingSeries) {
        openTestSeriesSubjects(pendingSeries.tsId, pendingSeries.tsTitle, pendingSeries.comboId);
        return;
    }
    window.renderProfileTabView();
}

function handleLogout() {
    window.showRwaConfirm({
        title: "Logout Account?",
        message: "Kya aap sach mein apne RWA Account se Logout karna chahte hain?",
        icon: "🚪", type: "danger", confirmText: "Yes, Logout", cancelText: "Cancel",
        onConfirm: () => {
            window.performCleanLocalLogout(true, "User clicked Logout");
            window.showRwaPopup({ title: "Logged Out", message: "Aap apne account se successfully logout ho chuke hain.", type: "success", icon: "✅" });
        }
    });
}
window.handleLogout = handleLogout;

// =====================================================
// GLOBAL STATE & READ-ONLY CLOUD VAULT FALLBACK HELPERS
// (Vault Writes ONLY happen via Nightly 11PM-12AM Auto-Scanner or Admin Panel)
// =====================================================
window.state = {
    currentSlide: "slideExplorer", previousSlide: "slideExplorer", activeAppTab: "tests", view: "ts_list",
    activeTokenObj: window.USER_TOKENS[0] || null, seriesTokenMap: {}, currentPdfUrl: "", tsMode: "paid_ts",
    activeComboId: null, activeComboTitle: "", activeSeriesId: null, activeSeriesTitle: "",
    activeTsSubId: null, activeTsSubName: "", testMap: {}, pendingTestKey: null, pendingPdfKey: null, pendingSeriesOpen: null,
    totalSeriesCount: 0, totalTestsCount: 0, knownTestIds: {}, allSeriesCombined: [], activeSeriesCategory: "all",
    lastRenderedTestList: [], activeTestFilter: "all"
};

const DB = {
    paidTestSeries: [
        { id: "708", title: "SSC GD Test Series 2026 (Book)", logo: "https://appx-content-v2.classx.co.in/subject/2026-07-08-0_5839850466807497.png", offer_price: 99, freetest: "1", paidtest: "42" },
        { id: "776", title: "MP Police Constable 2026 - सतपुड़ा Series", logo: "https://appx-content-v2.classx.co.in/subject/2026-09-18-0_25895258012558897.jpeg", offer_price: 99, freetest: "1", paidtest: "15" },
        { id: "700", title: "SSC GD भर्ती 2027 (वीर बैच) Paid Test Series", logo: "https://appx-wsb-gcp-mcdn.akamai.net.in/exam/2022-02-07-0.9839972577217094.png", offer_price: 99, freetest: "2", paidtest: "40" }
    ],
    tsSubjects: {}, tsTitles: {}
};

async function fetchVaultSeriesFallback() {
    if (typeof window.rwaSecureFetch !== "function") return [];
    try {
        const res = await window.rwaSecureFetch(`${NEW_BOT_API_BASE}/api/vault/series`);
        return (res.ok && res.data && Array.isArray(res.data.series)) ? res.data.series : [];
    } catch { return []; }
}

async function fetchVaultFoldersFallback(seriesId) {
    if (typeof window.rwaSecureFetch !== "function") return [];
    try {
        const res = await window.rwaSecureFetch(`${NEW_BOT_API_BASE}/api/vault/folders?series_id=${encodeURIComponent(seriesId)}`);
        return (res.ok && res.data && Array.isArray(res.data.folders)) ? res.data.folders : [];
    } catch { return []; }
}

async function fetchVaultTitlesFallback(seriesId, subjectId) {
    if (typeof window.rwaSecureFetch !== "function") return [];
    try {
        const res = await window.rwaSecureFetch(`${NEW_BOT_API_BASE}/api/vault/titles?series_id=${encodeURIComponent(seriesId)}&subject_id=${encodeURIComponent(subjectId || "-1")}`);
        return (res.ok && res.data && Array.isArray(res.data.tests)) ? res.data.tests : [];
    } catch { return []; }
}

// =====================================================
// SLIDE NAVIGATION & HEADER SYNC
// =====================================================
window.showSlide = function(slideId) {
    if (window.state.currentSlide !== slideId) window.state.previousSlide = window.state.currentSlide;
    window.state.currentSlide = slideId;
    ["slideExplorer", "slideTestAttempt", "slidePdf"].forEach(id => {
        const el = document.getElementById(id); if (!el) return;
        el.classList.toggle("hidden-slide", id !== slideId);
        el.classList.toggle("active-slide", id === slideId);
    });
    const hideChrome = (slideId === "slideTestAttempt" || slideId === "slidePdf");
    document.getElementById("topHeaderNav")?.classList.toggle("hidden", hideChrome);
    document.getElementById("appBottomNav")?.classList.toggle("hidden", hideChrome);
    window.scrollTo({ top: 0, behavior: "smooth" });
};

function updateExplorerHeaderMode() {
    const isRootSeries = window.state.view === "ts_list";
    document.getElementById("homeSeriesTopBlock")?.classList.toggle("hidden", !isRootSeries);
    document.getElementById("innerExplorerHeader")?.classList.toggle("hidden", isRootSeries);
    document.getElementById("testFilterChipsBar")?.classList.toggle("hidden", window.state.view !== "ts_tests");
}

function goHomeHub() {
    if (window.tcsTimerInterval) clearInterval(window.tcsTimerInterval);
    window.switchAppTab("tests");
    openTestSeriesExplorer("paid_ts", false);
}
window.goHomeHub = goHomeHub;

window.forceSyncCurrentExplorer = function() {
    if (typeof window.tsToast === "function") window.tsToast("🔄 Live + Cloud Vault sync ho raha hai...", "info");
    if (window.state.view === "ts_list") openTestSeriesExplorer("paid_ts", true);
    else if (window.state.view === "ts_subjects") openTestSeriesSubjects(window.state.activeSeriesId, window.state.activeSeriesTitle);
    else if (window.state.view === "ts_tests") openTestSeriesTitles(window.state.activeSeriesId, window.state.activeTsSubId || "-1", window.state.activeTsSubName || window.state.activeSeriesTitle);
};

function handleGlobalBack() {
    if (window.state.currentSlide === "slidePdf") { closePdfSlide(); return; }
    if (window.state.currentSlide === "slideTestAttempt") { window.exitCbtTest(); return; }
    if (window.state.currentSlide === "slideExplorer") {
        if (window.state.view === "ts_tests") {
            if (window.state.activeTsSubId === "-1") {
                if (window.state.activeComboId) openTestSeriesSubjects(window.state.activeComboId, window.state.activeComboTitle || "Combo Series", null);
                else openTestSeriesExplorer("paid_ts", false);
            } else {
                openTestSeriesSubjects(window.state.activeSeriesId, window.state.activeSeriesTitle, window.state.activeComboId);
            }
            return;
        }
        if (window.state.view === "ts_subjects") {
            if (window.state.activeComboId && String(window.state.activeComboId) !== String(window.state.activeSeriesId)) {
                openTestSeriesSubjects(window.state.activeComboId, window.state.activeComboTitle || "Combo Series", null);
            } else {
                openTestSeriesExplorer("paid_ts", false);
            }
            return;
        }
        if (window.state.view === "ts_combo") {
            window.state.activeComboId = null;
            openTestSeriesExplorer("paid_ts", false);
            return;
        }
        openTestSeriesExplorer("paid_ts", false);
    }
}
window.handleGlobalBack = handleGlobalBack;

// =====================================================
// API CALLER (CORS-SAFE HEADERS + WORKER FALLBACK)
// =====================================================
async function fetchRawJSONWithToken(endpoint, tokenObj) {
    const statusBadge = document.getElementById("apiStatus");
    const useTok = tokenObj || window.state.activeTokenObj || window.USER_TOKENS[0] || null;
    const authToken = useTok && useTok.token ? useTok.token : "";
    const resolvedUid = String((useTok && useTok.userId) || extractUidFromJwt(authToken) || "2321546");

    try {
        const headers = { ...RWA_CORS_SAFE_HEADERS, "User-ID": resolvedUid };
        if (authToken) headers["Authorization"] = authToken;
        const res = await fetch(`${API_BASE}${endpoint}`, { headers });
        const json = await res.json();
        if (statusBadge) statusBadge.textContent = "Live";
        return json;
    } catch {
        try {
            const cookieStr = `base_url=${encodeURIComponent(API_BASE + "/")}; Authorization=${authToken}; User-ID=${resolvedUid}`;
            const workerUrl = `${RWA_DEDICATED_WORKER}${encodeURIComponent(API_BASE + endpoint)}&cookie=${encodeURIComponent(cookieStr)}&token=${encodeURIComponent(authToken)}&uid=${encodeURIComponent(resolvedUid)}&base_url=${encodeURIComponent(API_BASE + "/")}`;
            const wRes = await fetch(workerUrl);
            if (wRes.ok) {
                const wJson = await wRes.json();
                if (statusBadge) statusBadge.textContent = "Live";
                return wJson;
            }
        } catch {}
        if (statusBadge) statusBadge.textContent = "Vault";
        return null;
    }
}

async function fetchAPIWithToken(endpoint, tokenObj, fallbackGetter) {
    const json = await fetchRawJSONWithToken(endpoint, tokenObj);
    if (json) {
        if (json.data && (Array.isArray(json.data) ? json.data.length > 0 : Object.keys(json.data).length > 0)) return json.data;
        if (json.test_titles && Array.isArray(json.test_titles) && json.test_titles.length > 0) return json.test_titles;
    }
    return fallbackGetter ? fallbackGetter() : [];
}

// =====================================================
// EXPLORER VIEWS (LIVE + READ-ONLY CLOUD VAULT MERGE — DELETED SERIES STAY LIVE!)
// =====================================================
function matchesSeriesCategory(title, cat) {
    if (!cat || cat === "all") return true;
    const t = String(title || "").toLowerCase();
    if (cat === "ssc") return /\bssc\b|cgl|chsl|gd|mts|cpo|steno/.test(t);
    if (cat === "police") return /police|si\b|constable|daroga|rpf|bsf|cisf|crpf/.test(t);
    if (cat === "railway") return /railway|rrb|ntpc|group\s*d|alp|technician|je\b/.test(t);
    if (cat === "defense") return /nda|cds|afcat|army|navy|air\s*force|coast\s*guard|agniveer|defense|defence/.test(t);
    if (cat === "up") return /\bup\b|upsssc|pet\b|uppcs|lekhpal|ro\/aro|bihar|mp\b|uksssc|rajasthan/.test(t);
    if (cat === "bank") return /bank|ibps|sbi|rrb\s*(po|clerk)|nabard/.test(t);
    return true;
}

window.applySeriesCategory = function(cat, btn) {
    window.state.activeSeriesCategory = cat;
    document.querySelectorAll("#seriesCategoryBar .cat-pill").forEach(b => b.classList.remove("active"));
    if (btn) btn.classList.add("active");
    drawPaidSeriesCards(window.state.allSeriesCombined || [], false);
};

function drawPaidSeriesCards(combined, updateTotals = true) {
    const grid = document.getElementById("mainGrid");
    const seen = new Set(), uniqueSeries = [];
    combined.forEach(ts => {
        const sid = ts && String(ts.id || ts.series_id || "").trim();
        if (sid && !seen.has(sid)) {
            seen.add(sid);
            uniqueSeries.push({ ...ts, id: sid });
        }
    });

    if (updateTotals) {
        let totalTestsSum = 0;
        uniqueSeries.forEach(ts => {
            const paidCnt = parseInt(ts.paidtest || ts.total_tests || ts.test_count || ts.saved_tests_count || 0) || 0;
            const freeCnt = parseInt(ts.freetest || 0) || 0;
            totalTestsSum += (paidCnt + freeCnt) > 0 ? (paidCnt + freeCnt) : 20;
        });
        window.state.allSeriesCombined = uniqueSeries;
        window.state.totalSeriesCount = uniqueSeries.length;
        window.state.totalTestsCount = totalTestsSum;
        if (window.TS_PRO_STORE) window.TS_PRO_STORE.search_cache.testSeries = uniqueSeries.map(x => ({ id: x.id, title: x.title }));
        window.updateDashboardUI();
    }

    const cat = window.state.activeSeriesCategory || "all";
    const visibleSeries = uniqueSeries.filter(ts => matchesSeriesCategory(ts.title, cat));
    grid.innerHTML = "";
    if (!visibleSeries.length) { grid.innerHTML = `<div class="col-span-full app-card p-8 text-center text-xs font-bold opacity-70">Is category mein koi test series nahi mili.</div>`; return; }

    visibleSeries.forEach(ts => {
        const paidCnt = parseInt(ts.paidtest || ts.total_tests || ts.test_count || ts.saved_tests_count || 0) || 0;
        const freeCnt = parseInt(ts.freetest || 0) || 0;
        const seriesTestTotal = (paidCnt + freeCnt) > 0 ? (paidCnt + freeCnt) : 20;
        const safeTitle = (ts.title || "Paid Test Series").replace(/'/g, "");
        const logo = (ts.logo || "https://placehold.co/600x320/4f46e5/ffffff?text=Test+Series").replace(/\\\//g, "/");

        let statusTag = `<span class="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">🔓 Unlocked</span>`;
        let btnLabel = "Open Series";
        if (ts._accessState === "vault") {
            statusTag = `<span class="text-xs font-extrabold text-sky-700 dark:text-sky-400">☁️ Vault Ready</span>`;
            btnLabel = "Open Vault";
        } else if (ts._accessState === "locked") {
            statusTag = `<span class="text-xs font-extrabold text-rose-600 dark:text-rose-400">🔒 Locked</span>`;
            btnLabel = "View Tests";
        }

        grid.innerHTML += `
            <div onclick="openTestSeriesSubjects('${ts.id}', '${safeTitle}')" class="grid-card cursor-pointer flex flex-col justify-between">
                <div>
                    <img src="${logo}" onerror="this.src='https://placehold.co/600x320/4f46e5/ffffff?text=RWA+Test+Series'" class="w-full h-44 object-cover">
                    <div class="p-4 pb-2">
                        <div class="flex justify-between items-center gap-2">
                            <span class="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-900 text-[10px] font-black">SERIES #${ts.id}</span>
                            <span class="px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-900 text-[10px] font-black">${seriesTestTotal} Tests</span>
                        </div>
                        <h3 class="font-black text-base mt-2 leading-snug">${ts.title}</h3>
                    </div>
                </div>
                <div class="p-4 pt-2 flex items-center justify-between gap-2">
                    ${statusTag}
                    <button type="button" class="btn-watch text-xs">${btnLabel}</button>
                </div>
            </div>`;
    });
}

async function openTestSeriesExplorer(mode = "paid_ts", forceRefresh = false) {
    window.state.tsMode = "paid_ts";
    window.state.view = "ts_list";
    window.state.activeComboId = null;
    window.state.activeComboTitle = "";
    updateExplorerHeaderMode();
    window.showSlide("slideExplorer");

    const grid = document.getElementById("mainGrid");
    const primaryTok = window.USER_TOKENS[0] || null;
    window.state.activeTokenObj = primaryTok;

    if (!forceRefresh) {
        const cached = readTsListCache();
        if (cached && cached.length > 0) {
            drawPaidSeriesCards(cached, true);
            ensureSeriesTokenMapLoaded(false);
            return;
        }
    }

renderTsSkeletonCards(grid, 6);

    const allTokens = await getAllTokensForSeries(forceRefresh);
    const ownedMap = {};
    const ownedTasks = allTokens.map(async tokObj => {
        const res = await fetchNewApiJSON(`/api/v1/app/me/test-series-ids`, tokObj);
        if (res && Array.isArray(res.ids)) {
            res.ids.forEach(rawId => {
                const sid = String(rawId);
                if (!ownedMap[sid]) {
                    ownedMap[sid] = tokObj;
                    window.state.seriesTokenMap[sid] = tokObj;
                }
            });
        }
    });

    const [storefrontItems, vaultSeries] = await Promise.all([
        fetchPaginatedItems(`/api/v1/storefront/test-series?kind=test_series&access=paid&limit=30`, null, 6),
        fetchVaultSeriesFallback(),
        ...ownedTasks
    ]);

    const ownedIds = Object.keys(ownedMap);
    const ownedSet = new Set(ownedIds);

    const vaultSeriesMap = {};
    (Array.isArray(vaultSeries) ? vaultSeries : []).forEach(vs => {
        const vid = vs && String(vs.series_id || vs.id || "").trim();
        if (vid) vaultSeriesMap[vid] = vs;
    });

    let liveCombined = Array.isArray(storefrontItems) ? [...storefrontItems] : [];
    if (ownedIds.length > 0) {
        const existingSet = new Set(liveCombined.map(x => String(x.id)));
        const missingOwned = ownedIds.filter(id => !existingSet.has(id));
        if (missingOwned.length > 0) {
            const extra = await Promise.all(
                missingOwned.map(id => fetchNewApiJSON(`/api/v1/app/test-series/${id}`, ownedMap[id] || primaryTok))
            );
            liveCombined = [...extra.filter(d => d && d.id), ...liveCombined];
        }
    }

    const normalizedLive = liveCombined.map(ts => {
        const sid = String(ts.id);
        const isOwned = Boolean(ts.isOwned) || ownedSet.has(sid);
        const vaultMatch = vaultSeriesMap[sid] || null;

        if (isOwned) {
            return {
                ...ts, id: sid, title: ts.title || "Paid Test Series",
                logo: (ts.thumbnailUrl || ts.logo || "").replace(/\\\//g, "/"),
                paidtest: String(ts.testCount || ts.paidtest || 0),
                isOwned: true, _accessState: "unlocked"
            };
        }
        if (vaultMatch) {
            return {
                ...ts, ...vaultMatch, id: sid,
                title: vaultMatch.title || ts.title || "Paid Test Series",
                logo: (vaultMatch.logo || ts.thumbnailUrl || ts.logo || "").replace(/\\\//g, "/"),
                paidtest: String(vaultMatch.saved_tests_count || vaultMatch.paidtest || ts.testCount || 0),
                isOwned: false, _fromVaultOnly: false, _hasVaultBackup: true, _accessState: "vault"
            };
        }
        return {
            ...ts, id: sid, title: ts.title || "Paid Test Series",
            logo: (ts.thumbnailUrl || ts.logo || "").replace(/\\\//g, "/"),
            paidtest: String(ts.testCount || ts.paidtest || 0),
            isOwned: false, _accessState: "locked"
        };
    });

    const liveIds = new Set(normalizedLive.map(x => x.id));
    const vaultOnly = (Array.isArray(vaultSeries) ? vaultSeries : [])
        .filter(vs => vs && !liveIds.has(String(vs.series_id || vs.id || "")))
        .map(vs => ({ ...vs, id: String(vs.series_id || vs.id), _fromVaultOnly: true, _hasVaultBackup: true, _accessState: "vault" }));

    const rank = { unlocked: 0, vault: 1, locked: 2 };
    const combined = [...normalizedLive, ...vaultOnly].sort((a, b) => (rank[a._accessState] ?? 2) - (rank[b._accessState] ?? 2));
    window._seriesTokenMapReady = true;
    writeTsListCache(combined);
    drawPaidSeriesCards(combined, true);
}
window.openTestSeriesExplorer = openTestSeriesExplorer;

async function openTestSeriesSubjects(tsId, tsTitle, comboId = null) {
    if (window.PORTAL_KILL_SWITCHES && window.PORTAL_KILL_SWITCHES.paid_test_series === false) {
        return window.showRwaPopup({ title: "Module Paused", message: "Paid Test Series abhi Admin dwara temporarily pause ki gayi hai.", type: "warn" });
    }

    // Locked Test Series ka folder kholne se pehle OTP Login COMPULSORY (Vault/Unlocked ka folder open ho jayega)
    const matchedSeries = (window.state.allSeriesCombined || []).find(
        x => x && String(x.id || x.series_id || "") === String(tsId)
    );
    const parentCombo = comboId
        ? (window.state.allSeriesCombined || []).find(x => x && String(x.id || x.series_id || "") === String(comboId))
        : null;
    const seriesMeta = matchedSeries || parentCombo || null;
    const isVaultSeries = Boolean(
        seriesMeta && (seriesMeta._accessState === "vault" || seriesMeta._hasVaultBackup || seriesMeta._fromVaultOnly)
    );
    const isUnlockedSeries = Boolean(
        seriesMeta && (seriesMeta._accessState === "unlocked" || seriesMeta.isOwned)
    );
    const isLockedSeries = !isVaultSeries && !isUnlockedSeries && (
        seriesMeta ? (seriesMeta._accessState === "locked" || !seriesMeta.isOwned) : !window.state.seriesTokenMap[String(tsId)]
    );

    if (isLockedSeries && (!isUserLoggedIn() || checkAndHandleExpiredToken(false))) {
        window.state.pendingSeriesOpen = {
            tsId: String(tsId),
            tsTitle: tsTitle,
            comboId: comboId ? String(comboId) : null
        };
        openLoginModal("🔒 यह लॉक्ड टेस्ट सीरीज़ है। इसके फ़ोल्डर और टेस्ट देखने के लिए पहले OTP से लॉगिन करें।");
        return;
    }

    window.state.activeSeriesId = String(tsId);
    window.state.activeSeriesTitle = tsTitle;
    window.state.activeComboId = comboId ? String(comboId) : null;
    window.switchAppTab("tests");

    const grid = document.getElementById("mainGrid");
    document.getElementById("crumbText").textContent = comboId ? `Combo #${comboId} • Series #${tsId}` : `Test Series #${tsId}`;
    document.getElementById("headingText").textContent = tsTitle;
    const innerInp = document.getElementById("innerSearchBox"); if (innerInp) innerInp.value = "";
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (typeof window.tsLogActivity === "function") window.tsLogActivity("OPEN_SERIES", `${tsTitle} (#${tsId})`);

    renderTsSkeletonCards(grid, 4);

    if (!window.state.seriesTokenMap[String(tsId)] && !window._seriesTokenMapReady) {
        await ensureSeriesTokenMapLoaded(false);
    }
    const useTok = getSeriesBoundToken(tsId);
    window.state.activeTokenObj = useTok;
    const query = comboId ? `?comboId=${encodeURIComponent(comboId)}` : "";

    const [detail, vaultSubs] = await Promise.all([
        fetchNewApiJSON(`/api/v1/app/test-series/${tsId}${query}`, useTok),
        fetchVaultFoldersFallback(tsId)
    ]);

    if (detail && detail.isCombo && Array.isArray(detail.comboSeries) && detail.comboSeries.length > 0) {
        window.state.view = "ts_combo";
        window.state.activeComboId = String(tsId);
        window.state.activeComboTitle = tsTitle;
        updateExplorerHeaderMode();

        grid.innerHTML = "";
        detail.comboSeries.forEach(sub => {
            if (window.state.seriesTokenMap[String(tsId)]) {
                window.state.seriesTokenMap[String(sub.id)] = window.state.seriesTokenMap[String(tsId)];
            }
            const subTitle = (sub.title || "Sub Series").replace(/'/g, "");
            const logo = (sub.thumbnailUrl || "https://placehold.co/600x320/4f46e5/ffffff?text=Series").replace(/\\\//g, "/");
            grid.innerHTML += `
                <div onclick="openTestSeriesSubjects('${sub.id}', '${subTitle}', '${tsId}')" class="grid-card cursor-pointer flex flex-col justify-between">
                    <div>
                        <img src="${logo}" onerror="this.src='https://placehold.co/600x320/4f46e5/ffffff?text=Series'" class="w-full h-40 object-cover">
                        <div class="p-4 pb-2">
                            <div class="flex justify-between items-center gap-2">
                                <span class="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-900 text-[10px] font-black">SUB-SERIES #${sub.id}</span>
                                <span class="px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-900 text-[10px] font-black">${sub.testCount || 0} Tests</span>
                            </div>
                            <h3 class="font-black text-base mt-2 leading-snug">${sub.title}</h3>
                        </div>
                    </div>
                    <div class="p-4 pt-2 flex justify-end"><button type="button" class="btn-watch text-xs">Open Folders →</button></div>
                </div>`;
        });
        return;
    }

    window.state.view = "ts_subjects";
    updateExplorerHeaderMode();
    const liveFolders = (detail && Array.isArray(detail.folders)) ? detail.folders.map(f => ({
        subjectid: String(f.id),
        subject_name: f.title || "Folder",
        subject_logo: (f.imageUrl || "").replace(/\\\//g, "/"),
        testCount: f.testCount || 0
    })) : [];

    const seenSub = new Set(), subs = [];
    [...liveFolders, ...(Array.isArray(vaultSubs) ? vaultSubs : [])].forEach(s => {
        const sid = s && String(s.subjectid || s.subject_id || "").trim();
        if (sid && !seenSub.has(sid)) { seenSub.add(sid); subs.push({ ...s, subjectid: sid }); }
    });

    if (!subs.length || (subs.length === 1 && String(subs[0].subjectid) === "-1")) {
        openTestSeriesTitles(tsId, "-1", tsTitle, comboId);
        return;
    }

    const safeSeriesTitle = tsTitle.replace(/'/g, "");
    grid.innerHTML = `
        <div onclick="openTestSeriesTitles('${tsId}', '-1', 'All Tests - ${safeSeriesTitle}', '${comboId || ""}')" class="grid-card p-4 flex items-center gap-4 cursor-pointer">
            <div class="w-16 h-16 rounded-2xl bg-indigo-600 text-white font-black text-lg flex items-center justify-center shadow-md shrink-0">ALL</div>
            <div class="flex-1 min-w-0">
                <span class="px-2 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[10px] font-black">ALL TESTS (${(detail && detail.testCount) || 0})</span>
                <h4 class="font-black text-base mt-1 truncate">📂 View All Tests Together</h4>
                <p class="text-xs text-blue-600 dark:text-sky-400 font-extrabold mt-1">Open All Mock Tests →</p>
            </div>
        </div>`;

    subs.forEach(s => {
        const sname = (s.subject_name || "Mock Tests").replace(/'/g, "");
        const logo = (s.subject_logo || `https://placehold.co/80x80/4f46e5/ffffff?text=${encodeURIComponent(sname.slice(0, 3))}`).replace(/\\\//g, "/");
        grid.innerHTML += `
            <div onclick="openTestSeriesTitles('${tsId}', '${s.subjectid}', '${sname}', '${comboId || ""}')" class="grid-card p-4 flex items-center gap-4 cursor-pointer">
                <img src="${logo}" onerror="this.src='https://placehold.co/80x80/4f46e5/ffffff?text=FOLDER'" class="w-16 h-16 rounded-2xl object-cover shadow-md shrink-0">
                <div class="flex-1 min-w-0">
                    <span class="px-2 py-0.5 rounded bg-indigo-100 text-indigo-900 text-[10px] font-black">FOLDER #${s.subjectid}${s.testCount ? ` • ${s.testCount} Tests` : ""}</span>
                    <h4 class="font-black text-base mt-1 truncate">📂 ${s.subject_name}</h4>
                    <p class="text-xs text-blue-600 dark:text-sky-400 font-extrabold mt-1">Open Folder Tests →</p>
                </div>
            </div>`;
    });
}
window.openTestSeriesSubjects = openTestSeriesSubjects;

async function openTestSeriesTitles(tsId, subId, subName, comboId = null) {
    window.state.view = "ts_tests";
    window.state.activeSeriesId = String(tsId);
    window.state.activeTsSubId = String(subId);
    window.state.activeTsSubName = subName;
    if (comboId) window.state.activeComboId = String(comboId);
    window.state.activeTestFilter = "all";
    document.querySelectorAll("#testFilterChipsBar .cat-pill").forEach((b, i) => b.classList.toggle("active", i === 0));
    window.switchAppTab("tests"); updateExplorerHeaderMode();
    document.getElementById("crumbText").textContent = window.state.activeSeriesTitle;
    document.getElementById("headingText").textContent = subName;
    const innerInp = document.getElementById("innerSearchBox"); if (innerInp) innerInp.value = "";
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (typeof window.tsLogActivity === "function") window.tsLogActivity("OPEN_FOLDER", `${subName} (Series #${tsId})`);

    const grid = document.getElementById("mainGrid");
    renderTsSkeletonCards(grid, 6);

    if (!window.state.seriesTokenMap[String(tsId)] && !window._seriesTokenMapReady) {
        await ensureSeriesTokenMapLoaded(false);
    }
    const useTok = getSeriesBoundToken(tsId);
    window.state.activeTokenObj = useTok;
    const params = new URLSearchParams({ limit: "50" });
    if (window.state.activeComboId) params.set("comboId", window.state.activeComboId);
    if (String(subId) !== "-1") params.set("folderId", String(subId));

    let [rawLive, vaultList] = await Promise.all([
        fetchPaginatedItems(`/api/v1/app/test-series/${tsId}/tests?${params.toString()}`, useTok, 8),
        fetchVaultTitlesFallback(tsId, subId)
    ]);

    if ((!rawLive || !rawLive.length) && String(subId) !== "-1") {
        params.delete("folderId");
        rawLive = await fetchPaginatedItems(`/api/v1/app/test-series/${tsId}/tests?${params.toString()}`, useTok, 8);
    }

    const vaultMap = {};
    (Array.isArray(vaultList) ? vaultList : []).forEach(vt => {
        const vid = vt && String(vt.id || vt.test_id || "").trim();
        if (vid) vaultMap[vid] = vt;
    });

    const normalizedLive = (Array.isArray(rawLive) ? rawLive : []).map(t => {
        const tid = String(t.id);
        const isLockedLive = Boolean(t.locked);
        const vaultMatch = vaultMap[tid] || null;
        const baseObj = {
            ...t,
            id: tid,
            title: t.title || "Mock Test",
            time: String(t.durationMinutes || t.time || 60),
            questions: t.questionCount || t.questions || 0,
            marks: t.maxMarks || t.marks || 0,
            positive_marks: t.marksPerQuestion !== undefined ? t.marksPerQuestion : 2,
            negative_marks: t.negativeMarks !== undefined ? t.negativeMarks : 0,
            free_flag: t.isFree ? "1" : "0",
            pdf_url: t.pdfUrl || t.pdf_url || "",
            test_series_id: String(tsId)
        };

        if (!isLockedLive) {
            return { ...baseObj, locked: false, _accessState: "unlocked" };
        }
        if (vaultMatch) {
            return {
                ...baseObj, ...vaultMatch, id: tid,
                title: vaultMatch.title || baseObj.title,
                locked: false, has_full_bank: true, _fromVault: true, _accessState: "vault"
            };
        }
        return { ...baseObj, locked: true, _fromVault: false, _accessState: "locked" };
    });

    const seenT = new Set(normalizedLive.map(x => x.id));
    const vaultOnlyTests = (Array.isArray(vaultList) ? vaultList : [])
        .filter(vt => vt && !seenT.has(String(vt.id || vt.test_id || "").trim()))
        .map(vt => ({ ...vt, id: String(vt.id || vt.test_id), locked: false, has_full_bank: true, _fromVault: true, _accessState: "vault" }));

    const tRank = { unlocked: 0, vault: 1, locked: 2 };
    const mergedList = [...normalizedLive, ...vaultOnlyTests].sort((a, b) => (tRank[a._accessState] ?? 2) - (tRank[b._accessState] ?? 2));

    window.state.lastRenderedTestList = mergedList;
    renderTestTitlesGrid(mergedList, tsId, useTok, "all");
}
window.openTestSeriesTitles = openTestSeriesTitles;

function decryptAppX(encStr) {
    if (!encStr || typeof encStr !== "string") return "";
    if (encStr.startsWith("http")) return encStr.trim();
    if (!encStr.includes(":")) return encStr.trim();
    try {
        const [cipherB64, ivB64] = encStr.split(":");
        const cipherParams = CryptoJS.lib.CipherParams.create({ ciphertext: CryptoJS.enc.Base64.parse(cipherB64.replace(/\\\//g, "/")) });
        const iv = CryptoJS.enc.Base64.parse(ivB64);
        const dec = CryptoJS.AES.decrypt(cipherParams, AES_KEY, { iv: iv, mode: CryptoJS.mode.CBC, padding: CryptoJS.pad.Pkcs7 });
        return dec.toString(CryptoJS.enc.Utf8).replace(/[\x00-\x1F\x7F]/g, "").trim();
    } catch { return ""; }
}

function resolvePdfUrl(encPdf, signedPdf) {
    const dec = decryptAppX(encPdf);
    if (dec && dec.startsWith("http")) return dec;
    if (signedPdf && signedPdf.startsWith("http")) return signedPdf;
    if (signedPdf && signedPdf.includes("URLPrefix=")) {
        try { const b64 = signedPdf.split("URLPrefix=")[1].split("&")[0].split("~")[0]; const decoded = atob(decodeURIComponent(b64)); if (decoded.startsWith("http")) return decoded; } catch {}
    }
    return signedPdf || dec || "";
}

function formatCardTimeLabel(rawTime) {
    const str = String(rawTime || "60").trim();
    if (str.includes("+")) return `${str.split("+").map(n => parseInt(n.trim()) || 0).reduce((a, b) => a + b, 0)} Mins`;
    return `${str} Mins`;
}

window.applyTestListFilter = function(mode, btn) {
    window.state.activeTestFilter = mode;
    document.querySelectorAll("#testFilterChipsBar .cat-pill").forEach(b => b.classList.remove("active"));
    if (btn) btn.classList.add("active");
    renderTestTitlesGrid(window.state.lastRenderedTestList || [], window.state.activeSeriesId, window.state.activeTokenObj, mode);
};

function renderTestTitlesGrid(list, tsId, boundTok, filterMode = "all") {
    const grid = document.getElementById("mainGrid");
    const testTok = boundTok || window.state.activeTokenObj || window.USER_TOKENS[0] || null;
    if (!list || !list.length) { grid.innerHTML = `<div class="col-span-full app-card p-10 text-center font-bold opacity-70">Is folder mein abhi koi test uplabdh nahi hai.</div>`; return; }

    let pausedMap = {};
    try { pausedMap = JSON.parse(localStorage.getItem("rwa_paused_tests_v1") || "{}"); } catch {}

    const enriched = list.map((t, idx) => {
        const rawId = String(t.id || `${tsId}_${idx}`);
        window.state.knownTestIds[rawId] = true;
        const tKey = `test_${rawId}`;
        const pdfUrl = resolvePdfUrl(t.pdf_url || t.test_solutions_pdf || t.pdf_summary_link, t.pdf_url);
        window.state.testMap[tKey] = { ...t, id: rawId, seriesId: tsId || t.test_series_id, resolvedPdf: pdfUrl, tokenObj: testTok };
        return { t, rawId, tKey, pdfUrl, attemptRecord: window.ATTEMPTED_TESTS[rawId] || null, isPaused: Boolean(pausedMap[rawId]) };
    });

    let filtered = enriched;
    if (filterMode === "unattempted") filtered = enriched.filter(x => !x.attemptRecord);
    else if (filterMode === "attempted") filtered = enriched.filter(x => Boolean(x.attemptRecord));
    else if (filterMode === "paused") filtered = enriched.filter(x => x.isPaused);
    else if (filterMode === "haspdf") filtered = enriched.filter(x => Boolean(x.pdfUrl));

    grid.innerHTML = "";
    if (!filtered.length) { grid.innerHTML = `<div class="col-span-full app-card p-8 text-center text-xs font-bold opacity-70">Is filter mein koi test nahi mila.</div>`; return; }

    filtered.forEach(({ t, rawId, tKey, pdfUrl, attemptRecord, isPaused }) => {
        const timeLabel = formatCardTimeLabel(t.time);
        const isSectional = String(t.time || "").includes("+") || String(t.restrict_part_switching) === "1";
        const hasOptional = String(t.show_sectionselector) === "1";

        let topBadgeHtml = "";
        if (attemptRecord) topBadgeHtml = `<span class="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-black">Score ${attemptRecord.score}/${attemptRecord.maxMarks}</span>`;
        else if (isPaused) topBadgeHtml = `<span class="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-black">Paused</span>`;

        let actionButtonsHtml = "";
        if (attemptRecord) {
            actionButtonsHtml = `
                <button onclick="launchCbtTest('${tKey}')" class="px-3.5 py-2 rounded-xl border border-indigo-300 font-extrabold text-xs cursor-pointer bg-transparent text-indigo-700 dark:text-sky-400">Re-Attempt</button>
                <button onclick='openSavedTestScorecard("${rawId}", "${tKey}", ${JSON.stringify({score: attemptRecord.score, maxMarks: attemptRecord.maxMarks, correct: attemptRecord.correct, incorrect: attemptRecord.incorrect, unattempted: attemptRecord.unattempted, accuracy: attemptRecord.accuracy, timeCorr: attemptRecord.timeCorr, timeInc: attemptRecord.timeInc, timeUna: attemptRecord.timeUna}).replace(/"/g, "&quot;")})' class="px-3.5 py-2 rounded-xl bg-emerald-600 text-white font-extrabold text-xs border-0 cursor-pointer">Scorecard</button>
                ${pdfUrl ? `<button onclick="openTestPdf('${tKey}')" class="btn-pdf1 text-xs">📄 PDF</button>` : ""}`;
        } else if (isPaused) {
            actionButtonsHtml = `<button onclick="launchCbtTest('${tKey}')" class="btn-watch flex-1 text-xs">Resume Test</button>${pdfUrl ? `<button onclick="openTestPdf('${tKey}')" class="btn-pdf1 text-xs">📄 PDF</button>` : ""}`;
        } else {
            actionButtonsHtml = `<button onclick="launchCbtTest('${tKey}')" class="btn-watch flex-1 text-xs">Start Test</button>${pdfUrl ? `<button onclick="openTestPdf('${tKey}')" class="px-4 py-2 rounded-xl bg-amber-100 text-amber-900 font-extrabold text-xs border-0 cursor-pointer">📄 PDF</button>` : ""}`;
        }

        grid.innerHTML += `
            <div class="grid-card p-4 sm:p-5 flex flex-col justify-between gap-3">
                <div>
                    <h4 class="font-black text-base sm:text-lg leading-snug">${t.title}</h4>
                    <div class="mt-2 flex items-center gap-2 flex-wrap">${topBadgeHtml}${t._fromVault || t.has_full_bank ? `<span class="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 text-[10px] font-black">☁️ Vault Ready</span>` : (t.locked ? `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-black">🔒 Locked</span>` : `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">🔓 Ready</span>`)}${isSectional ? `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-black">Sectional</span>` : ""}${hasOptional ? `<span class="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 text-[10px] font-black">Optional</span>` : ""}</div>
                    <div class="text-xs font-bold opacity-65 mt-2">${t.questions || 50} Qs • ${timeLabel} • ${t.marks || 100} Marks</div>
                </div>
                <div class="flex items-center gap-2 pt-2 border-t border-sky-200/40 dark:border-slate-700/60 flex-wrap">${actionButtonsHtml}</div>
            </div>`;
    });
    window.updateDashboardUI();
}

window.launchCbtTest = async function(tKey) {
    if (window.PORTAL_KILL_SWITCHES && window.PORTAL_KILL_SWITCHES.paid_test_series === false) {
        return window.showRwaPopup({ title: "Module Paused", message: "Tests abhi temporarily paused hain.", type: "warn" });
    }

    // Locked test ho ya Vault test — sabhi tests start karne se pehle OTP Login COMPULSORY hai
    if (!isUserLoggedIn() || checkAndHandleExpiredToken(false)) {
        window.state.pendingTestKey = tKey;
        openLoginModal("🔒 टेस्ट शुरू करने के लिए पहले OTP से लॉगिन करना ज़रूरी है।");
        return;
    }

    const t = window.state.testMap[tKey];
    if (!t) return;

    const userTok = window.USER_TOKENS[0] || null;
    if (!t.tokenObj && userTok) t.tokenObj = userTok;

    const mergeApiSections = (prevSecs, nextSecs) => {
        const base = Array.isArray(prevSecs) ? prevSecs : [];
        const incoming = Array.isArray(nextSecs) ? nextSecs : [];
        if (incoming.length === 0) return base;
        if (base.length === 0) return incoming;
        return incoming.map((sec, idx) => {
            const match = base.find(b =>
                (sec.id && b.id && String(sec.id) === String(b.id)) ||
                (sec.cmsSectionId && b.cmsSectionId && String(sec.cmsSectionId) === String(b.cmsSectionId))
            ) || base[idx] || {};
            return {
                ...match,
                ...sec,
                title: sec.title || sec.name || match.title || match.name || "",
                cmsSectionId: sec.cmsSectionId || match.cmsSectionId || ""
            };
        });
    };

    const extractAttemptObj = (raw) => {
        if (!raw || typeof raw !== "object") return null;
        if (raw.questionsUrl) return raw;
        if (raw.data && raw.data.questionsUrl) return raw.data;
        if (raw.attempt && raw.attempt.questionsUrl) return raw.attempt;
        return raw;
    };

    const applyAttemptPayload = (rawAttempt, tokObj) => {
        const attempt = extractAttemptObj(rawAttempt);
        if (!attempt) return;
        t.title = attempt.title || t.title;
        t.attemptId = attempt.attemptId || attempt.id || (t.myAttempt && t.myAttempt.attemptId) || "";
        t.test_questions_url = attempt.questionsUrl || t.test_questions_url;
        t.termsUrl = attempt.termsUrl || t.termsUrl || "";
        t.tokenObj = tokObj;
        t.questions = attempt.questionCount || t.questions;
        t.marks = attempt.maxMarks || t.marks;
        if (attempt.marksPerQuestion !== undefined) t.positive_marks = attempt.marksPerQuestion;
        if (attempt.negativeMarks !== undefined) t.negative_marks = attempt.negativeMarks;
        if (Array.isArray(attempt.sections) && attempt.sections.length > 0) {
            t.apiSections = mergeApiSections(t.apiSections, attempt.sections);
        }
        if (attempt.settings) {
            t.apiSettings = { ...(t.apiSettings || {}), ...attempt.settings };
            if (attempt.settings.restrictPartSwitching || attempt.settings.lockParts) t.restrict_part_switching = "1";
        }
        const secList = Array.isArray(t.apiSections) ? t.apiSections : [];
        const hasFixedSec = secList.length > 1 && secList.every(s => s.fixedTiming && Number(s.durationMinutes) > 0);
        t.time = hasFixedSec ? secList.map(s => Number(s.durationMinutes)).join("+") : String(attempt.durationMinutes || t.time || 60);
    };

    const tryStartAttempt = async (tokObj) => {
        if (!tokObj || !tokObj.token) return false;
        const assess = await fetchNewApiJSON(`/api/v1/app/assessments/${t.id}`, tokObj);
        if (assess && typeof assess === "object") {
            t.title = assess.title || t.title;
            t.examTheme = assess.examTheme || t.examTheme || "";
            t.termsUrl = assess.termsUrl || t.termsUrl || "";
            t.time = String(assess.durationMinutes || t.time || 60);
            t.questions = assess.questionCount || t.questions;
            t.marks = assess.maxMarks || t.marks;
            if (assess.marksPerQuestion !== undefined) t.positive_marks = assess.marksPerQuestion;
            if (assess.negativeMarks !== undefined) t.negative_marks = assess.negativeMarks;
            if (Array.isArray(assess.sections) && assess.sections.length > 0) {
                t.apiSections = mergeApiSections(t.apiSections, assess.sections);
            }
            if (assess.settings) {
                t.apiSettings = assess.settings;
                if (assess.settings.restrictPartSwitching || assess.settings.lockParts) t.restrict_part_switching = "1";
            }
            if (assess.myAttempt) t.myAttempt = assess.myAttempt;
            else if (assess.activeAttempt) t.myAttempt = assess.activeAttempt;
            else if (assess.latestAttempt) t.myAttempt = assess.latestAttempt;
            if (assess.locked !== undefined) t.locked = Boolean(assess.locked);
        }

        let rawAttempt = await fetchNewApiJSON(`/api/v1/app/assessments/${t.id}/attempts`, tokObj, {
            method: "POST",
            body: "{}",
            extraHeaders: { "Idempotency-Key": generateUUIDv4() }
        });
        let attempt = extractAttemptObj(rawAttempt);

        if (!attempt || !attempt.questionsUrl) {
            const existingAttId =
                (attempt && (attempt.attemptId || attempt.id)) ||
                (t.myAttempt && (t.myAttempt.attemptId || t.myAttempt.id)) || "";
            if (existingAttId) {
                const fetched = await fetchNewApiJSON(`/api/v1/app/attempts/${existingAttId}`, tokObj);
                attempt = extractAttemptObj(fetched);
            }
        }
        if (attempt && attempt.questionsUrl) { applyAttemptPayload(attempt, tokObj); return true; }
        return false;
    };

    if (t.id && !t.test_questions_url && !t._fromVault) {
        if (typeof window.tsToast === "function") window.tsToast("🔄 Test unlock aur load ho raha hai...", "info");

        // Priority: 1) Logged-in User Token -> 2) Series Bound Token -> 3) All Cloud DB Tokens
        const boundTok = getSeriesBoundToken(t.seriesId);
        const primaryTok = (t.locked && userTok) ? userTok : (boundTok || t.tokenObj || userTok);
        let ok = await tryStartAttempt(primaryTok);

        if (!ok) {
            const allToks = await getAllTokensForSeries();
            const orderedPool = [];
            const seenT = new Set();
            if (primaryTok && primaryTok.token) seenT.add(primaryTok.token);
            [userTok, boundTok, t.tokenObj, ...allToks].forEach(x => {
                if (x && x.token && !seenT.has(x.token)) {
                    seenT.add(x.token);
                    orderedPool.push(x);
                }
            });

            for (let i = 0; i < orderedPool.length && !ok; i += 4) {
                const batch = orderedPool.slice(i, i + 4);
                const results = await Promise.all(batch.map(tok => tryStartAttempt(tok)));
                const winIdx = results.findIndex(Boolean);
                if (winIdx >= 0) {
                    ok = true;
                    if (t.seriesId) window.state.seriesTokenMap[String(t.seriesId)] = batch[winIdx];
                }
            }
        }
        // Locked hone par bhi tcs-engine chalega (old terms.json/attempt.json + MongoDB Vault se load karne ke liye)
        t._liveLocked = !ok;
    }

    if (typeof window.launchTcsCbtEngine === "function") await window.launchTcsCbtEngine(tKey);
};

window.openTestPdf = function(tKey) {
    if (window.PORTAL_KILL_SWITCHES && window.PORTAL_KILL_SWITCHES.pdf_viewer === false) {
        return window.showRwaPopup({ title: "PDF Paused", message: "PDF Viewer abhi Admin dwara temporarily pause kiya gaya hai.", type: "warn" });
    }
    if (!isUserLoggedIn() || checkAndHandleExpiredToken(false)) { window.state.pendingPdfKey = tKey; openLoginModal(); return; }
    const t = window.state.testMap[tKey]; if (!t || !t.resolvedPdf) return;
    window.state.currentPdfUrl = t.resolvedPdf;
    if (typeof window.tsLogActivity === "function") window.tsLogActivity("OPEN_PDF", t.title || `Test #${t.id}`);
    window.showSlide("slidePdf");
    setPdfMode("official");
};

window.togglePdfNightMode = function() {
    const f = document.getElementById("pdfFrame"), btn = document.getElementById("pdfNightReadBtn");
    if (!f) return;
    const on = f.classList.toggle("pdf-night-invert");
    if (btn) btn.textContent = on ? "☀️ Day" : "🌙 Night";
};

function setPdfMode(mode) {
    const frame = document.getElementById("pdfFrame"), u = window.state.currentPdfUrl; if (!frame || !u) return;
    frame.src = mode === "google"
        ? `https://docs.google.com/viewer?url=${encodeURIComponent(u)}&embedded=true`
        : `${PDF_VIEWER_BASE}?url=${encodeURIComponent(u)}&theme=dark`;
}
function closePdfSlide() {
    const frame = document.getElementById("pdfFrame");
    if (frame) { frame.src = ""; frame.classList.remove("pdf-night-invert"); }
    const btn = document.getElementById("pdfNightReadBtn"); if (btn) btn.textContent = "🌙 Night";
    window.showSlide(window.state.previousSlide || "slideExplorer");
}
window.closePdfSlide = closePdfSlide;
window.setPdfMode = setPdfMode;

window.filterGrid = function(customVal) {
    const rawQ = typeof customVal === "string" ? customVal : (document.getElementById("searchBox")?.value || "");
    const q = rawQ.toLowerCase().trim();
    document.querySelectorAll("#mainGrid .grid-card").forEach(el => { el.style.display = el.innerText.toLowerCase().includes(q) ? "" : "none"; });
};

// =====================================================
// INIT
// =====================================================
if (window.USER_TOKENS.length > 0) syncAuthCookiesFromActiveToken(window.USER_TOKENS[0]);
updateTokenBadge();
window.updateDashboardUI();
restoreFromPermanentIDB();
openTestSeriesExplorer("paid_ts", false);
processPendingBotSync();
if (typeof window.checkTsPortalStatusAndNotices === "function") window.checkTsPortalStatusAndNotices();
checkIncomingChallengeUrl();
