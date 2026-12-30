/* Birkhill staff sign-in (central auth 29 Nov 2026). ONE shared login for every Birkhill staff app.
   Staff type their username (their staff name) and PIN. The phone remembers the sign-in until Sign out, 12 hours, or Vijay resets the PIN.
   PINs are checked by the central shop-apps auth API (not in the browser). A reset logs the person out on every app at once.
   Only Vijay can set or reset a PIN. Staff cannot change their own.
   Needs secure-data.js loaded first (Messages still decrypts stafflogin.json for signed instructions). */
(function () {
  if (window.BirkhillLogin) return;
  var NAME_KEY = "birkhill-staff-name";
  var SESSION_KEY = "birkhill-login-v2";
  var CACHE_KEY = "birkhill-stafflogin-cache-v1";
  var OVERRIDE_KEY = "birkhill-stafflogin-override-v1";
  var QUEUE_KEY = "birkhill-login-queue-v1";
  var TRIES_KEY = "birkhill-login-tries-v1";
  var CHECKED_KEYS = ["birkhill-paper-stockin-checked-by", "birkhill-pp-waste-checked-by", "birkhill-chiller-stockin-checked-by", "birkhill-chiller-wastage-checked-by"];
  var ENDPOINT = "https://script.google.com/macros/s/AKfycbz7eKFQN2UbbSA8-4nLzB9crDkQUE5b7_CJ3wnVfqmxODFIfz8G3XNpQ1_igg9SCNJbKg/exec";
  var AUTH_BASE = /(^|\.)github\.io$/i.test(location.hostname)
    ? "https://rewards-club-staging-production.up.railway.app"
    : "";
  var TTL = 12 * 3600 * 1000;
  var rawSet = Storage.prototype.setItem, rawRemove = Storage.prototype.removeItem, rawGet = Storage.prototype.getItem;
  var script = document.currentScript, BASE = script && script.src ? script.src.replace(/[^\/]*$/, "") : location.href.replace(/[^\/]*$/, "");
  var nogate = !!window.BIRKHILL_NO_GATE;
  (function () {
    var s = document.createElement("script");
    s.src = BASE + "grok-img.js";
    (document.head || document.documentElement).appendChild(s);
  })();
  var current = "";   // signed-in name, once signed in

  function get(k) { try { return rawGet.call(localStorage, k); } catch (e) { return null; } }
  function set(k, v) { try { rawSet.call(localStorage, k, v); } catch (e) {} }
  function del(k) { try { rawRemove.call(localStorage, k); } catch (e) {} }
  function jget(k, d) { try { var v = get(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function b64(buf) { var a = new Uint8Array(buf), s = ""; for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); }
  function unb64(s) { var bin = atob(s), out = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
  function norm(n) { return String(n || "").trim().replace(/\s+/g, " "); }
  function same(a, b) { return norm(a).toLowerCase() === norm(b).toLowerCase(); }
  function londonISO() {
    var p = {}; new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })
      .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    return p.year + "-" + p.month + "-" + p.day + "T" + (p.hour === "24" ? "00" : p.hour) + ":" + p.minute + ":" + p.second;
  }

  // ---------- PIN hashing: PBKDF2-SHA256, random salt per person ----------
  function pbkdf2(pin, saltB64, iter) {
    var enc = new TextEncoder();
    return crypto.subtle.importKey("raw", enc.encode(String(pin)), "PBKDF2", false, ["deriveBits"]).then(function (k) {
      return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unb64(saltB64), iterations: iter || 150000 }, k, 256);
    }).then(b64);
  }
  function newSalt() { return b64(crypto.getRandomValues(new Uint8Array(16))); }
  function makeCred(pin, iter) { var salt = newSalt(); return pbkdf2(pin, salt, iter).then(function (h) { return { salt: salt, hash: h }; }); }
  function hmac(keyB64, text) {
    return crypto.subtle.importKey("raw", unb64(keyB64), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]).then(function (k) {
      return crypto.subtle.sign("HMAC", k, new TextEncoder().encode(text));
    }).then(b64);
  }

  function api(path, opts) {
    opts = opts || {};
    var headers = { "Accept": "application/json", "Content-Type": "application/json" };
    if (opts.token) headers.Authorization = "Bearer " + opts.token;
    return window.fetch(AUTH_BASE + path, {
      method: opts.method || "GET",
      headers: headers,
      cache: "no-cache",
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (r) {
      return r.text().then(function (txt) {
        var body = {};
        try { body = txt ? JSON.parse(txt) : {}; } catch (e) { body = {}; }
        return { ok: r.ok, status: r.status, body: body };
      });
    });
  }
  function loadNames() {
    return api("/api/shop-apps/names").then(function (r) {
      if (!r.ok || !r.body || !Array.isArray(r.body.names)) throw new Error("no names");
      staffState = { staff: r.body.names.map(function (n) { return { name: n, active: true }; }) };
      return staffState;
    });
  }
  function revalidateSession() {
    var s = session();
    if (!s) { if (current) signOut("session"); return Promise.resolve(false); }
    if (!s.token) { signOut("session"); return Promise.resolve(false); }
    return api("/api/shop-apps/session", { token: s.token }).then(function (r) {
      if (!r.ok) { signOut("reset"); return false; }
      return true;
    }, function () {
      // Network error: keep a still-valid local session and try again later.
      return false;
    });
  }

  // ---------- staff list (server copy + this phone's newer owner edits) ----------
  var staffState = null;
  function loadStaff() {
    return fetch(BASE + "stafflogin.json", { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error("no list");
      return r.json();
    }).then(function (s) {
      if (!s || !Array.isArray(s.staff)) throw new Error("bad list");
      set(CACHE_KEY, JSON.stringify(s)); return s;
    }).catch(function () { return jget(CACHE_KEY, null); }).then(function (s) {
      var o = jget(OVERRIDE_KEY, null);
      if (o && o.state && (!s || Number(o.state.v) > Number(s.v || 0))) s = o.state;   // owner edit not on the server yet
      else if (o && s && Number(s.v || 0) >= Number(o.state && o.state.v || 0)) del(OVERRIDE_KEY);
      staffState = s || null; return staffState;
    });
  }
  function activeNames(s) { return ((s && s.staff) || []).filter(function (p) { return p.active !== false; }).map(function (p) { return p.name; }); }
  function findPerson(s, name) { var l = (s && s.staff) || []; for (var i = 0; i < l.length; i++) if (l[i].active !== false && same(l[i].name, name)) return l[i]; return null; }

  // ---------- events (sign in / out are logged to the same Camera Entries sheet as the other apps) ----------
  var sending = false;
  function send(ev) {
    var q = jget(QUEUE_KEY, []); q.push({ name: "STAFFLOGIN1: " + JSON.stringify(ev), photo: "", lines: [{ date: londonISO().slice(0, 10), qty: "0" }] });
    set(QUEUE_KEY, JSON.stringify(q.slice(-60))); flush();
  }
  function sendAlert(ev) {
    var q = jget(QUEUE_KEY, []); q.push({ name: "ALERT1: " + JSON.stringify(ev), photo: "", lines: [{ date: londonISO().slice(0, 10), qty: "0" }] });
    set(QUEUE_KEY, JSON.stringify(q.slice(-60))); flush();
  }
  function pinAlertText(name, iso) {
    var d = iso ? new Date(iso) : new Date();
    if (isNaN(d.getTime())) d = new Date();
    var p = {};
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "numeric", minute: "2-digit", hour12: true })
      .formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    var hour = String(p.hour || "").replace(/^0/, "") || "12";
    var ap = String(p.dayPeriod || "pm").replace(/\s/g, "").toLowerCase();
    return (name || "A staff member") + " changed their PIN at " + hour + ":" + p.minute + ap + " UK time";
  }
  function flush() {
    var q = jget(QUEUE_KEY, []); if (sending || !q.length) return; sending = true;
    fetch(ENDPOINT, { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(q[0]) })
      .then(function () { var q2 = jget(QUEUE_KEY, []); q2.shift(); set(QUEUE_KEY, JSON.stringify(q2)); sending = false; flush(); })
      .catch(function () { sending = false; setTimeout(flush, 20000); });
  }
  var nativeFetch = window.fetch;

  // ---------- session ----------
  function session() { var s = jget(SESSION_KEY, null); return s && s.name && s.token && Number(s.exp) > Date.now() ? s : null; }
  function applyName(name) {
    current = name;
    set(NAME_KEY, name);
    CHECKED_KEYS.forEach(function (k) { set(k, name); });
  }
  // while signed in, nobody can switch the shared staff name from inside an app (Home chips, Stock Count "add name", ...)
  Storage.prototype.setItem = function (k, v) {
    if (current && this === window.localStorage && k === NAME_KEY && String(v) !== current) v = current;
    if (current && this === window.localStorage && CHECKED_KEYS.indexOf(k) >= 0 && String(v) !== current) v = current;
    return rawSet.call(this, k, v);
  };
  Storage.prototype.removeItem = function (k) {
    if (current && this === window.localStorage && k === NAME_KEY) return;
    return rawRemove.call(this, k);
  };
  function signOut(why) {
    var sess = jget(SESSION_KEY, {}) || {};
    var who = current || sess.name || "";
    if (sess.token) { try { api("/api/shop-apps/logout", { method: "POST", token: sess.token }); } catch (e) {} }
    if (who) send({ t: "signout", staff: who, at: londonISO(), why: why || "button" });
    current = ""; del(SESSION_KEY); del(NAME_KEY); CHECKED_KEYS.forEach(del);
    location.reload();
  }
  function signIn(name, token, expiresAt) {
    applyName(name);
    var exp = expiresAt ? Date.parse(expiresAt) : (Date.now() + TTL);
    if (!exp || isNaN(exp)) exp = Date.now() + TTL;
    set(SESSION_KEY, JSON.stringify({ name: name, token: token || "", at: Date.now(), exp: exp }));
    send({ t: "signin", staff: name, at: londonISO() });
  }

  // ---------- fill every "staff name" box with the signed-in name (and lock it, so logs always carry the real name) ----------
  var NAME_FIELD = /(^|[^a-z])(staff|checkedby|who)(name)?($|[^a-z])|checkedby$|staff$/i;
  function isNameField(el) {
    if (!el || el.tagName !== "INPUT") return false;
    var t = (el.getAttribute("type") || "text").toLowerCase(); if (t !== "text") return false;
    if (el.getAttribute("data-bk-free") != null) return false;
    var id = el.id || "", ph = el.getAttribute("placeholder") || "";
    return NAME_FIELD.test(id) || /^(add )?(your|staff) name$/i.test(ph.trim()) || /^checked by$/i.test(ph.trim());
  }
  // These boxes always show the signed-in name. Any other staff-name box (such as an old record being viewed) is only filled when empty.
  var ALWAYS = /^(checkedBy|wasteCheckedBy|stockInCheckedBy|wastageCheckedBy|mdcStaff|dclStaff|psStaff|nStaff|supStaff|uStaff)$/;
  function put(el) { el.value = current; try { el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); } catch (e) {} }
  function fillFields() {
    if (!current) return;
    var list = document.querySelectorAll("input");
    for (var i = 0; i < list.length; i++) {
      var el = list[i]; if (!isNameField(el) || el.disabled) continue;
      if (ALWAYS.test(el.id || "")) {
        if (el.value !== current) put(el);
        if (!el.readOnly) { el.readOnly = true; el.style.background = "#eef5ee"; el.title = "Filled from your sign-in"; }
      } else if (!el.value.trim()) put(el);
    }
  }
  var fillTimer = null;
  function scheduleFill() { if (fillTimer) return; fillTimer = setTimeout(function () { fillTimer = null; fillFields(); }, 120); }

  // ---------- screens ----------
  var CSS = "#bk-login{position:fixed;inset:0;z-index:2147483000;background:linear-gradient(180deg,#0b3d1e,#145a32);color:#fff;font:16px/1.3 -apple-system,Segoe UI,Roboto,Arial,sans-serif;display:flex;flex-direction:column;align-items:center;overflow:auto;-webkit-tap-highlight-color:transparent}" +
    "#bk-login .in{width:100%;max-width:420px;padding:20px 18px 28px;box-sizing:border-box;text-align:center}" +
    "#bk-login img{height:64px;max-width:70%;object-fit:contain;background:#fff;border-radius:12px;padding:6px 10px;margin:8px 0 10px}" +
    "#bk-login .title{font-size:26px;margin:6px 0 4px;font-weight:800}#bk-login p{margin:4px 0 14px;opacity:.9;font-size:16px}" +
    "#bk-login .names{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:10px 0}" +
    "#bk-login .nm{font-size:22px;font-weight:700;padding:22px 8px;border-radius:16px;border:0;background:#fff;color:#0b3d1e;min-height:74px;word-break:break-word}" +
    "#bk-login .nm:active{background:#c8e6c9}" +
    "#bk-login .lnk{background:none;border:0;color:#cfe8d5;font-size:16px;text-decoration:underline;padding:12px;margin-top:6px}" +
    "#bk-login input.typed{width:100%;box-sizing:border-box;font-size:22px;padding:14px;border-radius:12px;border:0;text-align:center;margin:6px 0 10px}" +
    "#bk-login label.fld{display:block;text-align:left;font-weight:700;margin:10px 0 4px}" +
    "#bk-login .see{display:flex;align-items:center;justify-content:center;gap:8px;margin:4px 0 12px;font-weight:700}" +
    "#bk-login .see input{width:22px;height:22px}" +
    "#bk-login button.go{width:100%;font-size:20px;font-weight:800;padding:16px;border:0;border-radius:16px;background:#fff;color:#0b3d1e;margin-top:4px}" +
    "#bk-login .dots{display:flex;gap:16px;justify-content:center;margin:12px 0 16px}" +
    "#bk-login .dot{width:22px;height:22px;border-radius:50%;border:3px solid #fff;box-sizing:border-box}#bk-login .dot.on{background:#fff}" +
    "#bk-login .pad{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;max-width:300px;margin:0 auto}" +
    "#bk-login .k{font-size:30px;font-weight:700;padding:0;height:68px;border-radius:34px;border:0;background:rgba(255,255,255,.18);color:#fff}#bk-login .k:active{background:rgba(255,255,255,.42)}" +
    "#bk-login .k.ghost{background:none;font-size:18px}" +
    "#bk-login .msg{min-height:24px;margin:6px 0;color:#ffd7d7;font-weight:600}#bk-login a.wa{display:block;text-decoration:none;font-size:20px;font-weight:700;padding:18px 12px;border-radius:16px;background:#fff;color:#0b3d1e;margin:12px 0;line-height:1.3}#bk-login .msg.ok,#bk-login .okp{color:#e8f5e9;font-weight:700}" +
    "#bk-login .shake{animation:bkshake .35s}@keyframes bkshake{25%{transform:translateX(-10px)}75%{transform:translateX(10px)}}" +
    "#bk-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;background:#0b3d1e;color:#fff;padding:6px 12px;font:600 14px -apple-system,Segoe UI,Roboto,Arial,sans-serif;position:relative;z-index:50}" +
    "#bk-bar button{background:#fff;color:#0b3d1e;border:0;border-radius:8px;padding:6px 12px;font:700 13px inherit;font-family:inherit}";

  function addCss() { if (document.getElementById("bk-login-css")) return; var st = document.createElement("style"); st.id = "bk-login-css"; st.textContent = CSS; (document.head || document.documentElement).appendChild(st); }

  function pinOk(pin) { return /^[0-9]{4,10}$/.test(String(pin || "")); }

  function showLogin(onDone) {
    addCss();
    var root = document.createElement("div"); root.id = "bk-login"; document.documentElement.appendChild(root);
    var inner = document.createElement("div"); inner.className = "in"; root.appendChild(inner);
    var busy = false;
    function head(sub, title) {
      inner.innerHTML = "";
      var im = document.createElement("img"); im.src = BASE + "logo.png"; im.alt = "Birkhill Stores"; im.onerror = function () { im.style.display = "none"; }; inner.appendChild(im);
      var h = document.createElement("div"); h.className = "title"; h.textContent = title || "Sign in"; inner.appendChild(h);
      var p = document.createElement("p"); p.textContent = sub; inner.appendChild(p);
    }
    function signScreen(note) {
      head("Type your username and PIN");
      var userLab = document.createElement("label"); userLab.className = "fld"; userLab.setAttribute("for", "bk-user"); userLab.textContent = "Username"; inner.appendChild(userLab);
      var user = document.createElement("input"); user.id = "bk-user"; user.className = "typed"; user.placeholder = "Staff name"; user.autocomplete = "username"; user.autocapitalize = "words"; user.setAttribute("data-bk-free", "1"); inner.appendChild(user);
      var pinLab = document.createElement("label"); pinLab.className = "fld"; pinLab.setAttribute("for", "bk-pin"); pinLab.textContent = "PIN"; inner.appendChild(pinLab);
      var pin = document.createElement("input"); pin.id = "bk-pin"; pin.className = "typed"; pin.type = "password"; pin.inputMode = "numeric"; pin.placeholder = "4 to 10 numbers"; pin.autocomplete = "current-password"; pin.maxLength = 10; pin.setAttribute("data-bk-free", "1"); inner.appendChild(pin);
      var seeWrap = document.createElement("label"); seeWrap.className = "see";
      var see = document.createElement("input"); see.type = "checkbox"; see.id = "bk-see-pin";
      see.onchange = function () { pin.type = see.checked ? "text" : "password"; };
      seeWrap.appendChild(see); seeWrap.appendChild(document.createTextNode("See PIN")); inner.appendChild(seeWrap);
      var go = document.createElement("button"); go.type = "button"; go.className = "go"; go.textContent = "Sign in"; inner.appendChild(go);
      var msg = document.createElement("div"); msg.className = "msg"; msg.textContent = note || ""; inner.appendChild(msg);
      var fg = document.createElement("button"); fg.className = "lnk"; fg.type = "button"; fg.textContent = "Forgot PIN?"; fg.onclick = function () { forgotScreen(); }; inner.appendChild(fg);
      function submit() {
        if (busy) return;
        var name = norm(user.value);
        var code = String(pin.value || "").trim();
        if (!name) { msg.textContent = "Type your username."; return; }
        if (!pinOk(code)) { msg.textContent = "PIN must be 4 to 10 numbers."; return; }
        busy = true; msg.textContent = "Checking...";
        api("/api/shop-apps/login", { method: "POST", body: { name: name, pin: code } }).then(function (r) {
          busy = false;
          pin.value = "";
          if (r.ok && r.body && r.body.token) {
            signIn(r.body.name || name, r.body.token, r.body.expiresAt);
            root.remove(); onDone(); return;
          }
          msg.textContent = (r.body && r.body.error) ? r.body.error : "Wrong username or PIN. Try again.";
        }, function () {
          busy = false;
          pin.value = "";
          msg.textContent = "Sign-in is unavailable right now. Check the shop connection and try again.";
        });
      }
      go.onclick = submit;
      pin.onkeydown = function (e) { if (e.key === "Enter") submit(); };
      user.onkeydown = function (e) { if (e.key === "Enter") pin.focus(); };
      setTimeout(function () { try { user.focus(); } catch (e) {} }, 50);
    }
    function waPinResetLink(name) {
      return "https://wa.me/?text=" + encodeURIComponent((name || "A staff member") + " needs a PIN reset");
    }
    function ownerLink() {
      var box = document.createElement("div"); box.style.cssText = "margin-top:22px;padding-top:14px;border-top:1px solid rgba(255,255,255,.3)";
      var t = document.createElement("p"); t.textContent = "Are you Vijay?"; box.appendChild(t);
      var o = document.createElement("a"); o.className = "wa"; o.id = "bkOwnerReset"; o.href = BASE + "staff.html"; o.style.background = "#ffe9a8"; o.textContent = "Vijay: reset a staff PIN"; box.appendChild(o);
      var n = document.createElement("p"); n.style.fontSize = "14px"; n.textContent = "Sign in with your username and PIN first. Then open Staff PIN Management and type the owner PIN."; box.appendChild(n);
      return box;
    }
    function forgotScreen() {
      head("Type your username.", "Forgot PIN");
      var user = document.createElement("input"); user.className = "typed"; user.placeholder = "Staff name"; user.autocomplete = "username"; user.autocapitalize = "words"; user.setAttribute("data-bk-free", "1"); inner.appendChild(user);
      var go = document.createElement("button"); go.type = "button"; go.className = "go"; go.textContent = "Continue"; inner.appendChild(go);
      var msg = document.createElement("div"); msg.className = "msg"; inner.appendChild(msg);
      var back = document.createElement("button"); back.type = "button"; back.className = "lnk"; back.textContent = "Back to sign in"; back.onclick = function () { signScreen(); }; inner.appendChild(back);
      go.onclick = function () {
        var name = norm(user.value);
        if (!name) { msg.textContent = "Type your username."; return; }
        forgotHelp(name);
      };
    }
    function forgotHelp(who) {
      head("Only Vijay can set or reset your PIN.", "Forgot PIN");
      var a = document.createElement("a"); a.className = "wa"; a.href = waPinResetLink(who); a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = "Message Vijay on WhatsApp"; inner.appendChild(a);
      var rq = document.createElement("button"); rq.type = "button"; rq.className = "lnk"; rq.id = "bkAskPin"; rq.textContent = "Put my name on Vijay's PIN list"; inner.appendChild(rq);
      var rm = document.createElement("div"); rm.className = "msg"; inner.appendChild(rm);
      rq.onclick = function () {
        send({ t: "pin_reset_request", id: "PR" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), staff: who, at: londonISO() });
        rq.style.display = "none"; rm.className = "msg ok"; rm.textContent = "Done. " + who + " is on Vijay's list in Staff PIN Management.";
      };
      inner.appendChild(ownerLink());
      var back = document.createElement("button"); back.type = "button"; back.className = "lnk"; back.textContent = "Back to sign in"; back.onclick = function () { signScreen(); }; inner.appendChild(back);
    }
    signScreen();
  }

  function showBar() {
    var go = function () {
      if (document.getElementById("bk-bar") || !current) return;
      addCss();
      var bar = document.createElement("div"); bar.id = "bk-bar";
      var sp = document.createElement("span"); sp.textContent = "Signed in: " + current; bar.appendChild(sp);
      var b = document.createElement("button"); b.type = "button"; b.textContent = "Sign out"; b.onclick = function () { signOut("button"); }; bar.appendChild(b);
      document.body.insertBefore(bar, document.body.firstChild);
    };
    if (document.body) go(); else document.addEventListener("DOMContentLoaded", go);
  }

  function startSigned() {
    showBar(); fillFields();
    try { new MutationObserver(scheduleFill).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
    document.addEventListener("DOMContentLoaded", fillFields);
    window.addEventListener("load", function () { fillFields(); setTimeout(fillFields, 600); });
    setInterval(function () { if (!session()) signOut("12 hours"); else revalidateSession(); }, 60000);
    document.addEventListener("visibilitychange", function () { if (document.hidden) return; if (!session()) signOut("12 hours"); else revalidateSession(); });
    window.dispatchEvent(new CustomEvent("birkhill-login", { detail: { name: current } }));
    revalidateSession();
  }

  window.BirkhillLogin = { name: function () { return current; }, signOut: signOut, pbkdf2: pbkdf2, makeCred: makeCred, hmac: hmac, loadStaff: loadStaff, loadNames: loadNames, send: send, sendAlert: sendAlert, pinAlertText: pinAlertText,
    activeNames: activeNames, findPerson: findPerson, overrideKey: OVERRIDE_KEY, londonISO: londonISO, norm: norm, same: same, base: BASE, authBase: AUTH_BASE, api: api,
    sessionToken: function () { var s = session(); return s && s.token ? s.token : ""; } };

  if (nogate) return;
  var s = session();
  if (s) { applyName(s.name); startSigned(); }
  else {
    // hide the app until someone signs in
    var hide = document.createElement("style"); hide.id = "bk-hide"; hide.textContent = "body{visibility:hidden!important}"; document.documentElement.appendChild(hide);
    var start = function () { showLogin(function () { var h = document.getElementById("bk-hide"); if (h) h.remove(); startSigned(); }); };
    start();
  }
})();
