// =========================================================
// RWA CENTRAL SESSION HUB MODULE (session-hub.js)
// 1. Clean Multi-Cookie Parser (rwa_app_refresh safe)
// 2. Single-Flight Central Renewal (/api/session/fresh_token)
// 3. Zero False Logout (Sirf explicit relogin_required par logout)
// 4. Encrypted Cloud Token Pool (/api/get_tokens + series_id filter)
// 5. Proactive 5-Min, Tab-Resume & Online-Reconnect Keeper
// =========================================================

(function initRwaSessionHub() {
    const HUB_API_BASE = "https://rwaweb-hp11.onrender.com";
    const COOKIES_KEY = "rwa_session_cookies_v3";
    const TOKENS_KEY = "rwa_user_tokens_v2";
    const PENDING_SYNC_KEY = "pending_bot_sync";

    let _hubRefreshPromise = null;
    let _isSyncingQueue = false;

    // 1. Clean Multi-Cookie Parser (Expires=... aur comma-joined Set-Cookie safe)
    function parseAndSaveCookies(cookieHeaderStr) {
        if (!cookieHeaderStr) return;
        try {
            const existing = JSON.parse(localStorage.getItem(COOKIES_KEY) || "{}");
            const skipKeys = new Set([
                "path", "domain", "expires", "max-age",
                "samesite", "secure", "httponly", "priority"
            ]);
            const cleaned = String(cookieHeaderStr).replace(/expires=[^;]+/gi, "");
            cleaned.split(/[;,]\s*/).forEach(pair => {
                const idx = pair.indexOf("=");
                if (idx > 0) {
                    const k = pair.slice(0, idx).trim();
                    const v = pair.slice(idx + 1).trim();
                    if (k && v && !skipKeys.has(k.toLowerCase())) {
                        existing[k] = v;
                    }
                }
            });
            localStorage.setItem(COOKIES_KEY, JSON.stringify(existing));
        } catch {}
    }

    function getCookieHeaderString() {
        const base = "base_url=https%3A%2F%2Frozgarapinew.teachx.in%2F";
        try {
            const raw = localStorage.getItem(COOKIES_KEY);
            if (!raw) return base;
            const map = JSON.parse(raw);
            if (!map.base_url) map.base_url = "https%3A%2F%2Frozgarapinew.teachx.in%2F";
            return Object.entries(map).map(([k, v]) => `${k}=${v}`).join("; ");
        } catch {
            return base;
        }
    }

    function applyFreshTokenLocally(newTok) {
        const clean = typeof cleanRawToken === "function"
            ? cleanRawToken(newTok)
            : String(newTok || "").trim();
        if (!clean) return "";

        if (Array.isArray(window.USER_TOKENS) && window.USER_TOKENS.length > 0) {
            window.USER_TOKENS[0].token = clean;
            try { localStorage.setItem(TOKENS_KEY, JSON.stringify(window.USER_TOKENS)); } catch {}
            if (typeof window.rwaIdbSet === "function") {
                window.rwaIdbSet(TOKENS_KEY, window.USER_TOKENS);
            }
            if (window.state && window.state.activeTokenObj && !window.state.activeTokenObj.isAdmin) {
                window.state.activeTokenObj.token = clean;
            }
            if (typeof syncAuthCookiesFromActiveToken === "function") {
                syncAuthCookiesFromActiveToken(window.USER_TOKENS[0]);
            }
        }
        return clean;
    }

    // 2. Central Encrypted Session Renewal (POST /api/session/fresh_token)
    async function requestFreshToken() {
        if (_hubRefreshPromise) return _hubRefreshPromise;

        _hubRefreshPromise = (async () => {
            const tokObj = Array.isArray(window.USER_TOKENS) && window.USER_TOKENS[0];
            if (!tokObj || !tokObj.token) {
                return { ok: false, relogin_required: true, reason: "No active login session" };
            }

            if (typeof window.rwaSecureFetch !== "function") {
                return { ok: false, transientError: true, relogin_required: false, reason: "Security module not ready" };
            }

            const oldTok = tokObj.token;
            const uid = String(
                tokObj.userId ||
                (window.USER_PROFILE && (window.USER_PROFILE.userid || window.USER_PROFILE.id)) ||
                (typeof extractUidFromJwt === "function" ? extractUidFromJwt(oldTok) : "") ||
                ""
            ).trim();

            const did = typeof extractDidFromJwt === "function"
                ? extractDidFromJwt(oldTok)
                : (localStorage.getItem("rwa_device_id_v3") || "");
            const dfp = typeof window.rwaGetDeviceId === "function" ? window.rwaGetDeviceId() : "";

            try {
                const res = await window.rwaSecureFetch(`${HUB_API_BASE}/api/session/fresh_token`, {
                    method: "POST",
                    body: {
                        user_id: uid,
                        device_id: did,
                        old_token: oldTok,
                        device_fp: dfp
                    }
                });

                const d = (res && res.data) || {};

                if (res.ok && d.ok && d.token) {
                    const saved = applyFreshTokenLocally(d.token);
                    return {
                        ok: true,
                        relogin_required: false,
                        token: saved,
                        refreshed_now: Boolean(d.refreshed_now)
                    };
                }

                // Cookie dead / password changed / admin force-logout / non-v1
                if (d.relogin_required === true || res.status === 401) {
                    return {
                        ok: false,
                        relogin_required: true,
                        reason: d.reason || "Aapka session expire ho gaya hai. Kripya OTP se dobara login karein."
                    };
                }

                // Network/Render busy -> user ko logout mat karo
                return {
                    ok: false,
                    transientError: true,
                    relogin_required: false,
                    reason: d.error || `Server busy (HTTP ${res.status || 0})`
                };
            } catch (err) {
                return {
                    ok: false,
                    transientError: true,
                    relogin_required: false,
                    reason: (err && err.message) ? err.message : "Network error"
                };
            }
        })();

        try {
            return await _hubRefreshPromise;
        } finally {
            _hubRefreshPromise = null;
        }
    }

    // 3. Encrypted Cloud Token Pool Fetcher (GET /api/get_tokens)
    async function fetchEncryptedPoolTokens(options = {}) {
        if (typeof window.rwaSecureFetch !== "function") return [];
        const params = new URLSearchParams();
        if (options.seriesId) params.set("series_id", String(options.seriesId).trim());
        if (options.courseId) params.set("course_id", String(options.courseId).trim());
        if (options.strict) params.set("strict", "1");
        const qs = params.toString() ? `?${params.toString()}` : "";

        try {
            const res = await window.rwaSecureFetch(`${HUB_API_BASE}/api/get_tokens${qs}`, { method: "GET" });
            const json = res && res.data;
            if (res.ok && json && Array.isArray(json.tokens)) {
                return json.tokens;
            }
        } catch {}
        return [];
    }

    // 4. Encrypted Profile + Cookie + Device Sync Queue (POST /api/login)
    function enqueueEncryptedProfileSync(payload) {
        try {
            let queue = JSON.parse(localStorage.getItem(PENDING_SYNC_KEY) || "[]");
            if (!Array.isArray(queue)) queue = [];
            queue.push(payload);
            localStorage.setItem(PENDING_SYNC_KEY, JSON.stringify(queue.slice(-10)));
            flushEncryptedProfileSync();
        } catch {}
    }

    async function flushEncryptedProfileSync() {
        if (_isSyncingQueue || typeof window.rwaSecureFetch !== "function") return;
        let queue = [];
        try { queue = JSON.parse(localStorage.getItem(PENDING_SYNC_KEY) || "[]"); } catch {}
        if (!Array.isArray(queue) || queue.length === 0) return;

        _isSyncingQueue = true;
        try {
            const res = await window.rwaSecureFetch(`${HUB_API_BASE}/api/login`, {
                method: "POST",
                body: queue[0],
                keepalive: true
            });

            // Success ya permanently bad payload (400) -> queue se nikalo
            if ((res.ok && res.data && res.data.status === "success") || res.status === 400) {
                queue.shift();
                localStorage.setItem(PENDING_SYNC_KEY, JSON.stringify(queue));
                _isSyncingQueue = false;
                if (queue.length > 0) setTimeout(flushEncryptedProfileSync, 800);
            } else {
                _isSyncingQueue = false;
                setTimeout(flushEncryptedProfileSync, 12000);
            }
        } catch {
            _isSyncingQueue = false;
            setTimeout(flushEncryptedProfileSync, 12000);
        }
    }

    // 5. Proactive Session Keeper (Har 5 min + App Resume + Net Reconnect)
    async function proactiveSessionCheck(graceSeconds = 900) {
        if (typeof isUserLoggedIn !== "function" || !isUserLoggedIn()) return;
        const tok = window.USER_TOKENS[0] && window.USER_TOKENS[0].token;
        if (!tok || typeof window.rwaIsJwtExpired !== "function") return;
        if (!window.rwaIsJwtExpired(tok, graceSeconds)) return;

        const res = await requestFreshToken();
        if (res && res.relogin_required && typeof triggerExpiredRelogin === "function") {
            triggerExpiredRelogin(res.reason || "Aapka session expire ho gaya hai. Kripya dobara login karein.");
        }
    }

    setInterval(() => proactiveSessionCheck(1200), 5 * 60 * 1000);

    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
            proactiveSessionCheck(900);
            flushEncryptedProfileSync();
        }
    });

    window.addEventListener("online", () => {
        flushEncryptedProfileSync();
        proactiveSessionCheck(900);
    });

    window.rwaSessionHub = {
        parseAndSaveCookies,
        getCookieHeaderString,
        requestFreshToken,
        fetchEncryptedPoolTokens,
        enqueueEncryptedProfileSync,
        flushEncryptedProfileSync,
        proactiveSessionCheck
    };
})();
