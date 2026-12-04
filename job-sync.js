/* Birkhill job apps: big Sync button at the top. Staff press Sync before
   starting a job. Loads the latest till stock snapshot (no cache). Shows
   "Synced at HH:MM" when the till is up, or "Till offline, stock from <time>"
   when it is not. Never reads or prints the data key. */
(function () {
  if (window.BirkhillJobSync) return;

  var STALE_MS = 25 * 60 * 1000;
  var START_APPS = { chiller: 1, date: 1, paper: 1, stockin: 1 };
  var listeners = [];
  var state = {
    pressed: false,
    started: false,
    tillOk: null,
    offline: false,
    takenDisplay: "",
    takenAt: "",
    attemptedDisplay: "",
    stock: null,
    error: ""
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
    return "home";
  }
  function stockUrl() {
    var app = appName();
    var t = Date.now();
    if (app === "home") return "till_stock.json?t=" + t;
    return "../till_stock.json?t=" + t;
  }
  function digits(raw) { return String(raw || "").replace(/\D/g, ""); }
  function qty(raw) {
    var map = state.stock;
    if (!map) return null;
    var code = digits(raw);
    if (!code) return null;
    if (Object.prototype.hasOwnProperty.call(map, code)) return map[code];
    if (code.length > 13) {
      var base = code.slice(0, 13);
      if (Object.prototype.hasOwnProperty.call(map, base)) return map[base];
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
  function isStale(data) {
    data = data || state;
    if (!data || !data.takenAt) return true;
    if (data.tillOk === false || data.offline) return true;
    var at = parseIso(data.takenAt);
    if (!at) return true;
    return (Date.now() - at) > STALE_MS;
  }
  function hhmm(display, iso) {
    var m = String(display || "").match(/^(\d{1,2}:\d{2}(?:am|pm))/i);
    if (m) return m[1];
    var at = parseIso(iso);
    if (!at) return "";
    try {
      return new Date(at).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Europe/London" }).replace(" ", "").toLowerCase();
    } catch (e) { return ""; }
  }
  function whenText(data) {
    data = data || state;
    var from = data.takenDisplay || "";
    if (data.tillOk && !isStale(data) && from) {
      var hm = hhmm(from, data.takenAt);
      return hm ? ("Synced at " + hm) : ("Synced at " + from);
    }
    if (from) return "Till offline, stock from " + from;
    if (data.error) return "Could not load till stock. Press Sync to try again.";
    return "Press Sync to load current till stock.";
  }
  function lineWhenText(data) {
    data = data || state;
    var from = data.takenDisplay || "";
    if (data.tillOk && !isStale(data) && from) return "As at " + from + " (Europe/London)";
    if (from) return "Till offline, stock from " + from;
    return "Till stock snapshot could not be loaded.";
  }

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
      ".job-sync-meta.is-wait{color:#8a3b12}",
      ".job-sync-meta.is-offline{color:#9b1c1c}",
      ".job-sync-hint{margin:6px 0 0;font-size:.95rem;font-weight:700;color:#5b6573}",
      "#paperSyncBtn,#stockinSyncBtn{display:none !important}",
      "body.job-await-sync .job-work,body.job-await-start .job-work{pointer-events:none;opacity:.42;filter:grayscale(.15)}",
      ".till-when.is-offline,.till-stock.offline-note{color:#9b1c1c;font-weight:800}",
      ".p20-expected .till-when.is-offline{color:#9b1c1c}"
    ].join("");
    document.head.appendChild(s);
  }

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
  function updateChrome() {
    var app = appName();
    var start = document.getElementById("jobStartBtn");
    var syncBtn = document.getElementById("jobSyncBtn");
    document.body.classList.toggle("job-synced", state.pressed && state.tillOk && !isStale());
    document.body.classList.toggle("job-sync-offline", state.pressed && (state.offline || isStale()));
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
    if (state.pressed && state.tillOk && !isStale()) cls = "is-ok";
    else if (state.pressed && (state.offline || isStale() || state.error)) cls = "is-offline";
    if (state.pressed) setMeta(whenText(), cls);
    else setMeta("Press Sync before you start.", "");
    if (!state.pressed) setHint("This loads the current till stock, then you can start.");
    else if (needStart && !state.started && !hasOpenSession()) setHint("Stock updated. Press Start check to begin.");
    else if (state.offline || isStale()) setHint("You can still do the job. Counts will use the last till stock we have.");
    else setHint("");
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
      if (window.BirkhillDateCount) {
        var boxes = document.querySelectorAll ? null : null;
        if (typeof BirkhillDateCount.list === "function") { /* ignore */ }
      }
    } catch (e) {}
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
      '<p id="jobSyncMeta" class="job-sync-meta">Press Sync before you start.</p>' +
      '<p id="jobSyncHint" class="job-sync-hint">This loads the current till stock, then you can start.</p>' +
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
    return {
      pressed: state.pressed,
      started: state.started,
      tillOk: state.tillOk,
      offline: !!(state.offline || isStale()),
      takenDisplay: state.takenDisplay,
      takenAt: state.takenAt,
      attemptedDisplay: state.attemptedDisplay,
      stock: state.stock,
      error: state.error,
      whenText: whenText(),
      lineWhen: lineWhenText()
    };
  }

  function applyData(data) {
    if (!data || typeof data !== "object") return;
    state.tillOk = !!data.till_ok && !data.till_offline;
    state.offline = !state.tillOk;
    state.takenDisplay = data.taken_display || data.last_ok_display || "";
    state.takenAt = data.taken_at_iso || data.last_ok_at_iso || "";
    state.attemptedDisplay = data.attempted_display || "";
    state.stock = data.stock && typeof data.stock === "object" ? data.stock : (state.stock || {});
    state.error = data.error || "";
    if (state.tillOk && isStale()) {
      state.offline = true;
      state.tillOk = false;
    }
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

  function sync() {
    var btn = document.getElementById("jobSyncBtn");
    if (btn) { btn.disabled = true; btn.dataset.busy = "1"; }
    setMeta("Loading current till stock...", "is-wait");
    setHint("");
    return fetch(stockUrl()).then(function (res) {
      if (!res.ok) throw new Error("stock");
      return res.json();
    }).then(function (data) {
      applyData(data);
      state.pressed = true;
      state.error = "";
      updateChrome();
      notify();
      afterHooks();
    }).catch(function () {
      state.error = "offline";
      if (state.stock && state.takenDisplay) {
        state.pressed = true;
        state.tillOk = false;
        state.offline = true;
        updateChrome();
        notify();
      } else {
        setMeta("Could not load till stock. Check your connection and press Sync again.", "is-offline");
        setHint("The job cannot start until Sync works, or the last stock can be loaded.");
      }
      afterHooks();
    }).then(function () {
      if (btn) { btn.disabled = false; delete btn.dataset.busy; }
    });
  }

  var api = {
    qty: qty,
    whenText: whenText,
    lineWhen: lineWhenText,
    isStale: isStale,
    snapshot: snapshot,
    sync: sync,
    start: startJob,
    on: function (fn) { if (typeof fn === "function") listeners.push(fn); },
    get pressed() { return state.pressed; },
    get started() { return state.started; },
    get tillOk() { return state.tillOk && !isStale(); },
    get stock() { return state.stock; },
    get takenDisplay() { return state.takenDisplay; }
  };
  window.BirkhillJobSync = api;

  ready(function () {
    insertBar();
    // Re-mark work areas after the page's own scripts have painted.
    setTimeout(function () { markJobWork(); updateChrome(); }, 400);
  });
})();
