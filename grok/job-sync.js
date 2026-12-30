/* Birkhill job apps: big Sync button at the top. Staff press Sync before
   starting a job. Loads the latest till stock snapshot (no cache).

   6 Dec 2026 repair (offline issue):
   - Four separate status chips: Internet, Till, Stock data, Server.
   - "Till offline" is shown ONLY when the snapshot itself says the till failed
     (till_ok false / till_offline true). Old stock is shown as old stock on the
     Stock data chip (amber after stale_after_sec, red after about 2 hours), never
     as "Till offline".
   - Reconnects by itself: on "online", when the app comes back to the screen,
     and every 60 seconds while anything is degraded. Shows "Last checked".
   - The last good snapshot is kept on this phone (IndexedDB), so a job can start
     with no signal, clearly labelled as saved/old stock.
   - BirkhillOutbox: an offline-safe send queue for Camera Entries rows (unique id
     per row, flush and retry, "N waiting to send").
   Existing localStorage keys and job history are not touched. The
   BirkhillJobSync API is unchanged (new fields are only added).
   Never reads or prints the data key. */
(function () {
  if (window.BirkhillJobSync) return;

  var STALE_MS = 25 * 60 * 1000;          // default; the snapshot's own stale_after_sec wins
  var OLD_MS = 2 * 60 * 60 * 1000;        // red after about 2 hours
  var RETRY_MS = 60 * 1000;               // retry while degraded
  var CACHE_DB = "birkhill-job-sync-v1";  // new IndexedDB store, nothing old is reused or removed
  var START_APPS = { chiller: 1, date: 1, paper: 1, stockin: 1 };
  var listeners = [];
  var state = {
    pressed: false,
    started: false,
    tillOk: null,          // from the snapshot only
    offline: false,        // kept for old callers: true only when the snapshot says the till is offline
    takenDisplay: "",
    takenAt: "",
    lastOkDisplay: "",
    attemptedDisplay: "",
    attemptedAt: "",
    staleAfterMs: STALE_MS,
    stock: null,
    error: "",
    tillError: "",
    internet: "unknown",   // ok | down | unknown
    server: "unknown",     // ok | down | missing | locked | unknown
    cached: false,         // stock came from this phone's saved copy, not a fresh download
    lastCheckedAt: 0,
    checking: false
  };

  function ready(fn) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn);
    else fn();
  }
  function staff() {
    try { return (localStorage.getItem("birkhill-staff-name") || "").trim(); } catch (e) { return ""; }
  }
  function appName() {
    var p = (location.pathname || "").replace(/index\.html$/, "");
    if (/\/chiller\/?$/.test(p)) return "chiller";
    if (/\/date\/?$/.test(p)) return "date";
    if (/\/count\/?$/.test(p)) return "count";
    if (/\/paper\/?$/.test(p)) return "paper";
    if (/\/stockin\/?$/.test(p)) return "stockin";
    if (/\/shelf\/?$/.test(p)) return "shelf";
    if (/\/fill\/?$/.test(p)) return "fill";
    if (/\/messages\/?$/.test(p)) return "messages";
    return "home";
  }
  function base() { return appName() === "home" ? "" : "../"; }
  function stockUrl() { return base() + "till_stock.json?t=" + Date.now(); }
  function probeUrl() { return base() + "nav.js?probe=" + Date.now(); }   // not cached by any service worker
  function digits(raw) { return String(raw || "").replace(/\D/g, ""); }
  function qty(raw) {
    var map = state.stock;
    if (!map) return null;
    var code = digits(raw);
    if (!code) return null;
    if (Object.prototype.hasOwnProperty.call(map, code)) return map[code];
    if (code.length > 13) {
      var b13 = code.slice(0, 13);
      if (Object.prototype.hasOwnProperty.call(map, b13)) return map[b13];
    }
    if (code.length === 12 && Object.prototype.hasOwnProperty.call(map, "0" + code)) return map["0" + code];
    if (code.length === 13 && code.charAt(0) === "0" && Object.prototype.hasOwnProperty.call(map, code.slice(1))) {
      return map[code.slice(1)];
    }
    return null;
  }
  function parseIso(iso) {
    if (!iso) return 0;
    var n = Date.parse(iso);
    return isNaN(n) ? 0 : n;
  }
  function ukTime(ms) {
    if (!ms) return "";
    try {
      return new Date(ms).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Europe/London" }).replace(" ", "").toLowerCase();
    } catch (e) { return ""; }
  }
  function ageMs(data) {
    data = data || state;
    var at = parseIso(data.takenAt);
    return at ? Math.max(0, Date.now() - at) : null;
  }
  function ageText(ms) {
    if (ms == null) return "";
    var m = Math.round(ms / 60000);
    if (m < 1) return "just now";
    if (m < 60) return m + " min old";
    var h = Math.floor(m / 60), r = m % 60;
    if (h < 48) return h + "h " + (r < 10 ? "0" : "") + r + "m old";
    return Math.round(h / 24) + " days old";
  }
  /* Stock data age only. Does NOT look at the till status any more. */
  function isStale(data) {
    data = data || state;
    if (!data || !data.takenAt) return true;
    var a = ageMs(data);
    if (a == null) return true;
    return a > (data.staleAfterMs || STALE_MS);
  }
  function stockLevel(data) {
    data = data || state;
    if (!data.takenAt || !data.stock) return "none";
    var a = ageMs(data);
    if (a == null) return "none";
    if (a > OLD_MS) return "old";
    if (a > (data.staleAfterMs || STALE_MS)) return "stale";
    return "ok";
  }
  function tillDown(data) { data = data || state; return data.tillOk === false; }
  function hhmm(display, iso) {
    var m = String(display || "").match(/^(\d{1,2}:\d{2}(?:am|pm))/i);
    if (m) return m[1];
    return ukTime(parseIso(iso));
  }
  function whenText(data) {
    data = data || state;
    var from = data.takenDisplay || "";
    if (from && tillDown(data)) return "Till offline, stock from " + from;
    if (from && data.cached && state.server !== "ok") {
      var why = state.internet === "down" ? "No signal." : (state.server === "missing" ? "Stock file not on the server." : (state.server === "locked" ? "Data key missing on this phone." : "Server not answering."));
      return why + " Using saved stock from " + from + " (" + ageText(ageMs(data)) + ")";
    }
    if (from && isStale(data)) return "Stock data is old: from " + from + " (" + ageText(ageMs(data)) + "). Till was OK at its last check.";
    if (from) {
      var hm = hhmm(from, data.takenAt);
      return hm ? ("Synced at " + hm) : ("Synced at " + from);
    }
    if (data.error) return "Could not load till stock. Press Sync to try again.";
    return "Press Sync to load current till stock.";
  }
  function lineWhenText(data) {
    data = data || state;
    var from = data.takenDisplay || "";
    if (from && tillDown(data)) return "Till offline, stock from " + from;
    if (from && (isStale(data) || data.cached)) return "Old stock: as at " + from + " (" + ageText(ageMs(data)) + ")";
    if (from) return "As at " + from + " (Europe/London)";
    return "Till stock snapshot could not be loaded.";
  }
  /* "ok" | "stale" | "offline" | "none": for the per-line colour in Chiller and Date. */
  function lineLevel(data) {
    data = data || state;
    if (!data.takenDisplay) return "none";
    if (tillDown(data)) return "offline";
    if (isStale(data) || data.cached) return "stale";
    return "ok";
  }

  /* ---------- this phone's saved copy of the last good snapshot (IndexedDB) ---------- */
  function idb() {
    return new Promise(function (res, rej) {
      if (!window.indexedDB) return rej(new Error("no idb"));
      var r = indexedDB.open(CACHE_DB, 1);
      r.onupgradeneeded = function () {
        var db = r.result;
        if (!db.objectStoreNames.contains("snap")) db.createObjectStore("snap");
        if (!db.objectStoreNames.contains("outbox")) db.createObjectStore("outbox", { keyPath: "id" });
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function idbDo(store, mode, fn) {
    return idb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(store, mode), st = tx.objectStore(store), out;
        var req = fn(st);
        if (req) req.onsuccess = function () { out = req.result; };
        tx.oncomplete = function () { res(out); };
        tx.onerror = tx.onabort = function () { rej(tx.error); };
      });
    });
  }
  function saveSnapshot(data) {
    if (!data || !data.stock || !data.taken_at_iso) return Promise.resolve();
    return idbDo("snap", "readwrite", function (st) { return st.put(data, "till_stock"); }).catch(function () {});
  }
  function loadSnapshot() {
    return idbDo("snap", "readonly", function (st) { return st.get("till_stock"); }).catch(function () { return null; });
  }

  /* ---------- chips ---------- */
  function injectCss() {
    if (document.getElementById("job-sync-css")) return;
    var s = document.createElement("style");
    s.id = "job-sync-css";
    s.textContent = [
      ".job-sync-bar{margin:0 0 14px;padding:12px 12px 14px;border-radius:16px;background:#fff8e6;border:2px solid #e0a100;box-shadow:0 2px 8px rgba(24,52,42,.08)}",
      "body.job-synced .job-sync-bar{background:#e8f6ec;border-color:#b7e0c2}",
      "body.job-sync-offline .job-sync-bar{background:#fdecea;border-color:#e57373}",
      ".job-sync-btn{display:block;width:100%;min-height:56px;border:0;border-radius:14px;background:#17643F;color:#fff;font-weight:800;font-size:1.2rem;letter-spacing:.01em;cursor:pointer}",
      ".job-sync-btn:disabled{opacity:.65;cursor:default}",
      ".job-sync-btn:active{opacity:.85}",
      ".job-sync-start{display:block;width:100%;min-height:52px;margin-top:10px;border:2px solid #17643F;border-radius:14px;background:#fff;color:#17643F;font-weight:800;font-size:1.05rem;cursor:pointer}",
      ".job-sync-start:disabled{opacity:.5;cursor:default;border-color:#9aa;color:#667;background:#f3f3f3}",
      ".job-sync-meta{margin:10px 0 0;font-size:1.02rem;font-weight:800;color:#5b6573;line-height:1.35}",
      ".job-sync-meta.is-ok{color:#17643F}",
      ".job-sync-meta.is-wait,.job-sync-meta.is-stale{color:#8a3b12}",
      ".job-sync-meta.is-offline{color:#9b1c1c}",
      ".job-sync-hint{margin:6px 0 0;font-size:.95rem;font-weight:700;color:#5b6573}",
      ".job-sync-chips{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 0}",
      ".js-chip{display:inline-flex;align-items:center;gap:5px;padding:5px 9px;border-radius:999px;font-size:.86rem;font-weight:800;line-height:1.2;border:1.5px solid #c9d1d9;background:#fff;color:#5b6573}",
      ".js-chip::before{content:'';width:9px;height:9px;border-radius:50%;background:#9aa4ae;flex:0 0 auto}",
      ".js-chip.ok{border-color:#b7e0c2;background:#e8f6ec;color:#17643F}.js-chip.ok::before{background:#1f8a4c}",
      ".js-chip.warn{border-color:#f0c36d;background:#fff4dc;color:#8a3b12}.js-chip.warn::before{background:#e0a100}",
      ".js-chip.bad{border-color:#e57373;background:#fdecea;color:#9b1c1c}.js-chip.bad::before{background:#c62828}",
      ".job-sync-checked{margin:6px 0 0;font-size:.85rem;font-weight:700;color:#5b6573}",
      "#paperSyncBtn,#stockinSyncBtn{display:none !important}",
      "body.job-await-sync .job-work,body.job-await-start .job-work{pointer-events:none;opacity:.42;filter:grayscale(.15)}",
      ".till-when.is-offline,.till-stock.offline-note{color:#9b1c1c;font-weight:800}",
      ".till-when.is-stale{color:#8a3b12;font-weight:800}",
      ".p20-expected .till-when.is-offline{color:#9b1c1c}"
    ].join("");
    document.head.appendChild(s);
  }
  function chipInfo() {
    var c = {};
    var online = navigator.onLine !== false && state.internet !== "down";
    c.internet = state.internet === "unknown" && navigator.onLine !== false ? { cls: "", text: "Internet: checking" }
      : online ? { cls: "ok", text: "Internet: OK" } : { cls: "bad", text: "Internet: no signal" };
    if (state.server === "ok") c.server = { cls: "ok", text: "Server: OK" };
    else if (state.server === "missing") c.server = { cls: "bad", text: "Server: stock file missing" };
    else if (state.server === "locked") c.server = { cls: "bad", text: "Server: data key missing on this phone" };
    else if (state.server === "down") c.server = { cls: "bad", text: online ? "Server: not answering" : "Server: not reachable" };
    else c.server = { cls: "", text: "Server: checking" };
    if (state.tillOk === true) c.till = { cls: state.cached ? "warn" : "ok", text: state.cached ? "Till: last known OK" : "Till: OK" + (state.attemptedDisplay ? " (" + hhmm(state.attemptedDisplay, state.attemptedAt) + ")" : "") };
    else if (state.tillOk === false) c.till = { cls: "bad", text: "Till: offline" + (state.attemptedDisplay ? " at " + hhmm(state.attemptedDisplay, state.attemptedAt) : "") };
    else c.till = { cls: "", text: "Till: not checked yet" };
    var lv = stockLevel();
    if (lv === "none") c.stock = { cls: state.error ? "bad" : "", text: state.error ? "Stock data: none on this phone" : "Stock data: not loaded" };
    else {
      var t = "Stock data: " + hhmm(state.takenDisplay, state.takenAt) + " (" + ageText(ageMs()) + ")" + (state.cached ? ", saved copy" : "");
      c.stock = { cls: lv === "ok" ? (state.cached ? "warn" : "ok") : (lv === "stale" ? "warn" : "bad"), text: t };
    }
    return c;
  }
  function renderChips() {
    var box = document.getElementById("jobSyncChips");
    if (!box) return;
    var c = chipInfo();
    var html = "";
    [["internet", "jsChipInternet"], ["till", "jsChipTill"], ["stock", "jsChipStock"], ["server", "jsChipServer"]].forEach(function (k) {
      var it = c[k[0]];
      html += '<span id="' + k[1] + '" class="js-chip ' + it.cls + '" data-state="' + (it.cls || "unknown") + '">' + esc(it.text) + "</span>";
    });
    var n = outboxCount();
    if (n) html += '<span id="jsChipOutbox" class="js-chip warn" data-state="warn">' + n + " waiting to send</span>";
    box.innerHTML = html;
    var lc = document.getElementById("jobSyncChecked");
    if (lc) lc.textContent = state.lastCheckedAt ? ("Last checked " + ukTime(state.lastCheckedAt) + (state.checking ? ", checking now..." : (degraded() ? ". Trying again every minute." : ""))) : (state.checking ? "Checking..." : "");
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (ch) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]; }); }

  function setMeta(text, cls) {
    var el = document.getElementById("jobSyncMeta");
    if (!el) return;
    el.textContent = text;
    el.className = "job-sync-meta" + (cls ? " " + cls : "");
  }
  function setHint(text) {
    var el = document.getElementById("jobSyncHint");
    if (el) el.textContent = text || "";
  }
  function fresh() { return state.tillOk === true && !state.cached && !isStale() && state.internet !== "down"; }
  function degraded() {
    return state.internet === "down" || state.server !== "ok" || state.tillOk !== true || state.cached || isStale() || !!state.error;
  }
  function updateChrome() {
    var app = appName();
    var start = document.getElementById("jobStartBtn");
    var syncBtn = document.getElementById("jobSyncBtn");
    document.body.classList.toggle("job-synced", state.pressed && fresh());
    document.body.classList.toggle("job-sync-offline", state.pressed && (tillDown() || (!!state.error && !state.stock)));
    document.body.classList.toggle("job-sync-stale", state.pressed && !fresh() && !tillDown());
    var needStart = !!START_APPS[app];
    var gated = needStart && !state.started && !hasOpenSession();
    document.body.classList.toggle("job-await-sync", gated && !state.pressed);
    document.body.classList.toggle("job-await-start", gated && state.pressed);
    if (start) {
      start.hidden = !needStart || hasOpenSession();
      start.disabled = !state.pressed;
    }
    if (syncBtn && !syncBtn.dataset.busy) syncBtn.disabled = false;
    enableKnownStarts();
    var cls = "is-wait";
    if (state.pressed && fresh()) cls = "is-ok";
    else if (state.pressed && tillDown()) cls = "is-offline";
    else if (state.pressed && state.stock) cls = "is-stale";
    else if (state.pressed && state.error) cls = "is-offline";
    if (state.pressed) setMeta(whenText(), cls);
    else setMeta("Press Sync before you start.", "");
    if (!state.pressed) setHint("This loads the current till stock, then you can start.");
    else if (needStart && !state.started && !hasOpenSession()) setHint(fresh() ? "Stock updated. Press Start check to begin." : "You can start. Counts will use the stock shown above, and saves wait on this phone until there is signal.");
    else if (!fresh()) setHint("You can still do the job. Counts will use the last till stock we have.");
    else setHint("");
    renderChips();
  }

  function markJobWork() {
    var app = appName();
    var nodes = [];
    if (app === "chiller") {
      nodes = ["priority20Card", "checkFields", "gapPanel"].map(function (id) { return document.getElementById(id); });
      var cards = document.querySelectorAll("body > .card, #priority20Card");
      cards.forEach(function (n) { nodes.push(n); });
    } else if (app === "date") {
      document.querySelectorAll("body > .card").forEach(function (n) { nodes.push(n); });
    } else if (app === "paper") {
      document.querySelectorAll(".modes, .kinds, body > .card, #deliveryJobCard, #loadState").forEach(function (n) { nodes.push(n); });
    } else if (app === "stockin") {
      ["tabs", "view", "mgrbar"].forEach(function (id) { nodes.push(document.getElementById(id)); });
    }
    nodes.forEach(function (n) { if (n) n.classList.add("job-work"); });
  }

  function hasOpenSession() {
    try {
      if (appName() === "chiller" || appName() === "date") {
        var el = document.getElementById("dcProgress");
        if (el && /This check:/.test(el.textContent || "")) return true;
        if (window.dc && typeof dc.summary === "function") {
          var sm = dc.summary();
          if (sm && sm.session) return true;
        }
      }
      if (appName() === "count" && window.S && S && !S.finished) return true;
    } catch (e) {}
    return false;
  }

  function enableKnownStarts() {
    var ok = state.pressed || hasOpenSession();
    ["startBtn", "dcStartNew"].forEach(function (id) {
      var b = document.getElementById(id);
      if (!b) return;
      if (id === "startBtn") {
        b.disabled = !ok;
        if (!ok) b.setAttribute("title", "Press Sync first");
        else b.removeAttribute("title");
      }
    });
  }

  function insertBar() {
    if (document.getElementById("jobSyncBar")) return;
    injectCss();
    var bar = document.createElement("div");
    bar.id = "jobSyncBar";
    bar.className = "job-sync-bar";
    var app = appName();
    var startLabel = (app === "paper" || app === "stockin") ? "Start" : "Start check";
    var startHtml = START_APPS[app] ? '<button type="button" id="jobStartBtn" class="job-sync-start" disabled>' + startLabel + "</button>" : "";
    bar.innerHTML = '<button type="button" id="jobSyncBtn" class="job-sync-btn">Sync</button>' +
      '<div id="jobSyncChips" class="job-sync-chips" aria-live="polite"></div>' +
      '<p id="jobSyncMeta" class="job-sync-meta">Press Sync before you start.</p>' +
      '<p id="jobSyncHint" class="job-sync-hint">This loads the current till stock, then you can start.</p>' +
      '<p id="jobSyncChecked" class="job-sync-checked"></p>' +
      startHtml;
    var anchor = document.querySelector("h1") || document.querySelector("header");
    if (anchor && anchor.parentNode) {
      if (anchor.nextSibling) anchor.parentNode.insertBefore(bar, anchor.nextSibling);
      else anchor.parentNode.appendChild(bar);
    } else if (document.body) {
      document.body.insertBefore(bar, document.body.firstChild);
    }
    document.getElementById("jobSyncBtn").addEventListener("click", function () { sync(); });
    var start = document.getElementById("jobStartBtn");
    if (start) start.addEventListener("click", function () { startJob(); });
    markJobWork();
    hookStartButtons();
    updateChrome();
  }

  function hookStartButtons() {
    document.addEventListener("click", function (ev) {
      var t = ev.target;
      if (!t) return;
      var id = t.id || (t.closest && t.closest("button") && t.closest("button").id) || "";
      if (id === "startBtn" || id === "goD" || id === "dcStartNew" || id === "aNew" || id === "repNext") {
        if (!state.pressed && !hasOpenSession()) {
          ev.preventDefault();
          ev.stopPropagation();
          ev.stopImmediatePropagation();
          flashSync("Press Sync first, then start.");
        }
      }
    }, true);
  }

  function flashSync(msg) {
    var bar = document.getElementById("jobSyncBar");
    if (bar) {
      try { bar.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {}
      bar.style.boxShadow = "0 0 0 3px #e0a100";
      setTimeout(function () { bar.style.boxShadow = ""; }, 1400);
    }
    setMeta(msg || "Press Sync first, then start.", "is-wait");
  }

  function startJob() {
    if (!state.pressed) {
      flashSync("Press Sync first, then start.");
      return;
    }
    state.started = true;
    updateChrome();
    var ev = new CustomEvent("birkhill-job-start", { detail: snapshot() });
    document.dispatchEvent(ev);
    var newBtn = document.getElementById("dcStartNew");
    if (newBtn && document.getElementById("dcReady") && !document.getElementById("dcReady").classList.contains("hidden")) {
      try { newBtn.click(); } catch (e) {}
    }
  }

  function snapshot() {
    var a = ageMs();
    return {
      pressed: state.pressed,
      started: state.started,
      tillOk: state.tillOk,
      offline: tillDown(),                 // till offline per the snapshot only (old stock is NOT offline)
      stale: !!state.takenAt && isStale(),
      stockLevel: stockLevel(),
      ageMs: a,
      ageText: ageText(a),
      cached: state.cached,
      internet: state.internet,
      server: state.server,
      till: state.tillOk === true ? "ok" : (state.tillOk === false ? "offline" : "unknown"),
      lastCheckedAt: state.lastCheckedAt,
      outbox: outboxCount(),
      takenDisplay: state.takenDisplay,
      takenAt: state.takenAt,
      attemptedDisplay: state.attemptedDisplay,
      stock: state.stock,
      error: state.error,
      whenText: whenText(),
      lineWhen: lineWhenText(),
      lineLevel: lineLevel()
    };
  }

  function applyData(data, cached) {
    if (!data || typeof data !== "object") return;
    state.tillOk = (data.till_ok === true || data.till_ok === 1) && !data.till_offline;
    state.offline = !state.tillOk;
    state.takenDisplay = data.taken_display || data.last_ok_display || "";
    state.takenAt = data.taken_at_iso || data.last_ok_at_iso || "";
    state.lastOkDisplay = data.last_ok_display || "";
    state.attemptedDisplay = data.attempted_display || "";
    state.attemptedAt = data.attempted_at_iso || "";
    var sa = Number(data.stale_after_sec);
    state.staleAfterMs = (sa > 0 ? sa * 1000 : STALE_MS);
    state.stock = data.stock && typeof data.stock === "object" ? data.stock : (state.stock || {});
    state.tillError = data.error || "";
    state.cached = !!cached;
  }

  function notify() {
    var snap = snapshot();
    listeners.forEach(function (fn) { try { fn(snap); } catch (e) {} });
    document.dispatchEvent(new CustomEvent("birkhill-job-sync", { detail: snap }));
  }

  function afterHooks() {
    var hooks = [];
    if (typeof window.birkhillAfterJobSync === "function") hooks.push(window.birkhillAfterJobSync);
    if (typeof window.requestPaperSync === "function") hooks.push(window.requestPaperSync);
    if (typeof window.requestStockinSync === "function") hooks.push(window.requestStockinSync);
    hooks.forEach(function (fn) {
      try { fn(); } catch (e) {}
    });
  }

  /* Internet or server? A small plain file from the same site answers that. */
  function probe() {
    if (navigator.onLine === false) return Promise.resolve(false);
    return fetch(probeUrl(), { cache: "no-store" }).then(function (r) { return !!r && r.ok; }, function () { return false; });
  }

  var lastData = null;
  /* manual: staff pressed Sync. Auto checks (reconnect, retry) never press Sync for staff. */
  function check(manual) {
    if (state.checking) return Promise.resolve();
    state.checking = true;
    renderChips();
    return fetch(stockUrl()).then(function (res) {
      if (!res.ok) {
        var e = new Error("stock");
        e.status = res.status; e.statusText = res.statusText || "";
        throw e;
      }
      return res.json();
    }).then(function (data) {
      state.internet = "ok";
      state.server = "ok";
      state.error = "";
      lastData = data;
      applyData(data, false);
      saveSnapshot(data);
      state.lastCheckedAt = Date.now();
      if (manual) state.pressed = true;
      return true;
    }).catch(function (err) {
      var status = err && err.status;
      return probe().then(function (siteUp) {
        state.internet = siteUp ? "ok" : "down";
        if (status === 403 && /no key/i.test(err.statusText || "")) state.server = "locked";
        else if (siteUp && status && status !== 503) state.server = "missing";
        else state.server = "down";
        state.error = "offline";
        state.lastCheckedAt = Date.now();
        if (state.stock && state.takenDisplay) {
          state.cached = true;          // what we have is now this phone's copy; the till status is the last known one
          if (manual) state.pressed = true;
          return false;
        }
        return loadSnapshot().then(function (snap) {
          if (snap && snap.stock) {
            applyData(snap, true);
            if (manual) state.pressed = true;
          }
          return false;
        });
      });
    }).then(function (ok) {
      state.checking = false;
      if (manual || state.pressed) {
        if (state.pressed) { updateChrome(); notify(); }
        else {
          setMeta("Could not load till stock. Check your connection and press Sync again.", "is-offline");
          setHint("The job cannot start until Sync works, or the last stock can be loaded.");
          renderChips();
        }
      } else {
        updateChrome();
      }
      return ok;
    });
  }

  function sync() {
    var btn = document.getElementById("jobSyncBtn");
    if (btn) { btn.disabled = true; btn.dataset.busy = "1"; }
    setMeta("Loading current till stock...", "is-wait");
    setHint("");
    return check(true).then(function () {
      afterHooks();
      flushOutbox();
    }).then(function () {
      if (btn) { btn.disabled = false; delete btn.dataset.busy; }
      updateChrome();
    });
  }

  /* ---------- auto-reconnect ---------- */
  function barHidden() {
    var bar = document.getElementById("jobSyncBar");
    try { return !!bar && getComputedStyle(bar).display === "none"; } catch (e) { return false; }
  }
  function autoCheck() {
    if (document.visibilityState === "hidden") return;
    if (barHidden() && !state.pressed) { flushOutbox(); return; }   // e.g. Fill hides the Sync bar: no extra stock download

    check(false).then(function () { flushOutbox(); });
  }
  function startWatch() {
    window.addEventListener("online", function () { state.internet = "unknown"; renderChips(); autoCheck(); });
    window.addEventListener("offline", function () { state.internet = "down"; if (state.server === "ok") state.server = "down"; updateChrome(); });
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") autoCheck(); });
    setInterval(function () { if (degraded()) autoCheck(); else renderChips(); }, RETRY_MS);
    setInterval(function () { if (state.pressed) updateChrome(); else renderChips(); }, 30000);   // ages move on
  }

  /* ---------- BirkhillOutbox: offline-safe Camera Entries send queue ---------- */
  var OUTBOX_KEY = "birkhill-outbox-v1";   // new key; small index only. Rows with photos live in IndexedDB.
  function jget(k, d) { try { var v = JSON.parse(localStorage.getItem(k) || "null"); return v == null ? d : v; } catch (e) { return d; } }
  function jset(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function outboxList() { return jget(OUTBOX_KEY, []); }
  function outboxCount() { return outboxList().length; }
  function rowId() {
    var r = "";
    try { var a = new Uint8Array(6); crypto.getRandomValues(a); for (var i = 0; i < a.length; i++) r += ("0" + a[i].toString(16)).slice(-2); }
    catch (e) { r = Math.random().toString(16).slice(2, 14); }
    return "Q" + Date.now().toString(36) + r;
  }
  var outboxSending = false;
  function tagged(payload, id) {
    var p = {};
    for (var k in payload) if (Object.prototype.hasOwnProperty.call(payload, k)) p[k] = payload[k];
    p.qid = id;   // extra JSON field only. The row name is NOT changed, so every box parser reads it exactly as before.
    return p;
  }
  function postRaw(endpoint, payload) {
    return fetch(endpoint, { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(payload) });
  }
  function putBody(item, payload) {
    return idbDo("outbox", "readwrite", function (st) { return st.put({ id: item.id, payload: payload }); }).then(function () { return true; }, function () { return false; });
  }
  function getBody(id) {
    return idbDo("outbox", "readonly", function (st) { return st.get(id); }).then(function (r) { return r && r.payload; }, function () { return null; });
  }
  function delBody(id) { return idbDo("outbox", "readwrite", function (st) { return st.delete(id); }).catch(function () {}); }
  /* Queue one row. Resolves once it is safely on this phone ({queued:true}) or sent ({sent:true}). */
  function enqueue(endpoint, payload, opts) {
    var id = rowId();
    var body = tagged(payload, id);
    var item = { id: id, endpoint: endpoint, at: new Date().toISOString(), app: appName(), tries: 0 };
    var hasPhoto = !!(body.photo && String(body.photo).length > 2000);
    var stored = hasPhoto ? putBody(item, body) : Promise.resolve(false);
    return stored.then(function (inIdb) {
      if (inIdb) item.idb = 1; else item.payload = body;
      var list = outboxList(); list.push(item);
      if (!jset(OUTBOX_KEY, list)) {
        // phone storage is full: keep the photo out of the index and try again
        if (!inIdb && body.photo) { item.payload = tagged(payload, id); item.payload.photo = ""; list[list.length - 1] = item; jset(OUTBOX_KEY, list); }
      }
      renderChips();
      return flushOutbox().then(function () {
        var still = outboxList().some(function (q) { return q.id === id; });
        return { id: id, sent: !still, queued: still };
      });
    });
  }
  function flushOutbox() {
    if (outboxSending) return Promise.resolve();
    var list = outboxList();
    if (!list.length) { renderChips(); return Promise.resolve(); }
    if (navigator.onLine === false) { renderChips(); return Promise.resolve(); }
    outboxSending = true;
    var it = list[0];
    var bodyP = it.idb ? getBody(it.id) : Promise.resolve(it.payload);
    return bodyP.then(function (body) {
      if (!body) {   // nothing to send (storage lost it): drop the index entry, never block the queue
        jset(OUTBOX_KEY, outboxList().filter(function (q) { return q.id !== it.id; }));
        outboxSending = false; return flushOutbox();
      }
      return postRaw(it.endpoint, body).then(function () {
        jset(OUTBOX_KEY, outboxList().filter(function (q) { return q.id !== it.id; }));
        if (it.idb) delBody(it.id);
        outboxSending = false;
        renderChips();
        document.dispatchEvent(new CustomEvent("birkhill-outbox", { detail: { sent: it.id, waiting: outboxCount() } }));
        return flushOutbox();
      }, function () {
        var l2 = outboxList(); l2.forEach(function (q) { if (q.id === it.id) q.tries = (q.tries || 0) + 1; }); jset(OUTBOX_KEY, l2);
        outboxSending = false;
        renderChips();
        document.dispatchEvent(new CustomEvent("birkhill-outbox", { detail: { failed: it.id, waiting: outboxCount() } }));
      });
    });
  }
  window.BirkhillOutbox = {
    send: enqueue,
    flush: flushOutbox,
    count: outboxCount,
    list: function () { return outboxList().map(function (q) { return { id: q.id, at: q.at, app: q.app, tries: q.tries || 0 }; }); }
  };
  window.addEventListener("online", function () { flushOutbox(); });
  setInterval(function () { if (outboxCount()) flushOutbox(); }, 30000);

  var api = {
    qty: qty,
    whenText: whenText,
    lineWhen: lineWhenText,
    lineLevel: lineLevel,
    isStale: isStale,
    snapshot: snapshot,
    sync: sync,
    check: function () { return check(false); },
    start: startJob,
    on: function (fn) { if (typeof fn === "function") listeners.push(fn); },
    get pressed() { return state.pressed; },
    get started() { return state.started; },
    get tillOk() { return state.tillOk === true; },
    get stock() { return state.stock; },
    get takenDisplay() { return state.takenDisplay; },
    get status() { return { internet: state.internet, server: state.server, till: state.tillOk === true ? "ok" : (state.tillOk === false ? "offline" : "unknown"), stock: stockLevel(), cached: state.cached, lastCheckedAt: state.lastCheckedAt }; }
  };
  window.BirkhillJobSync = api;

  ready(function () {
    insertBar();
    // Re-mark work areas after the page's own scripts have painted.
    setTimeout(function () { markJobWork(); updateChrome(); }, 400);
    // Quiet first check: fills the chips (does not press Sync for staff), then keeps watching.
    setTimeout(function () { autoCheck(); }, 800);
    setTimeout(flushOutbox, 1500);
    startWatch();
  });
})();
