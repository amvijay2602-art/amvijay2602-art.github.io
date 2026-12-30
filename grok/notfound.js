/* Birkhill not-found items (29 Nov 2026). Shared by the Stock Count app and the Date Check app.
   Items counted 0 or marked not found stay off counts and date checks until new stock arrives
   from a supplier, or a manager brings them back. Milk and bread that sold in the last 14 days stay visible.
   Saves "NF1: {json}" rows to the Camera Entries sheet. The box (not_found.py) is the source of truth.
   Nothing here writes to the till. */
(function () {
  "use strict";
  var ENDPOINT = "https://script.google.com/macros/s/AKfycbz7eKFQN2UbbSA8-4nLzB9crDkQUE5b7_CJ3wnVfqmxODFIfz8G3XNpQ1_igg9SCNJbKg/exec";
  var K = { queue: "birkhill-nfound-queue-v1", local: "birkhill-nfound-local-v1", staff: "birkhill-staff-name" };
  function jget(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function jset(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function parts() { var o = {}; new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).formatToParts(new Date()).forEach(function (p) { o[p.type] = p.value; }); return o; }
  function nowAt() { var o = parts(); return o.year + "-" + o.month + "-" + o.day + "T" + (o.hour === "24" ? "00" : o.hour) + ":" + o.minute + ":" + o.second; }
  function ukDate(iso) { iso = String(iso || ""); if (iso.length < 10) return iso || "Not known"; var s = iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4); if (iso.length >= 16) { var h = +iso.slice(11, 13); s += " " + ((h % 12) || 12) + ":" + iso.slice(14, 16) + (h < 12 ? "am" : "pm"); } return s; }
  function staff() { try { return (localStorage.getItem(K.staff) || "").trim(); } catch (e) { return ""; } }
  function bkey(b) { return String(b || "").replace(/\D/g, "").replace(/^0+/, ""); }
  function uid() { return "NF" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  var sending = false;
  function send(ev) {
    var q = jget(K.queue, []); q.push({ name: "NF1: " + JSON.stringify(ev), photo: "", lines: [{ date: nowAt().slice(0, 10), qty: "0" }] }); jset(K.queue, q); flush();
  }
  function flush() {
    var q = jget(K.queue, []); if (sending || !q.length) return; sending = true;
    fetch(ENDPOINT, { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(q[0]) })
      .then(function () { var q2 = jget(K.queue, []); q2.shift(); jset(K.queue, q2); sending = false; flush(); })
      .catch(function () { sending = false; setTimeout(flush, 20000); });
  }
  setTimeout(flush, 1500); window.addEventListener("online", flush);

  var SERVER = {};
  function setServer(recs) {
    SERVER = {};
    (recs || []).forEach(function (r) {
      if (r && r.pid != null) SERVER[String(r.pid)] = r;
      (r && r.b || []).forEach(function (b) { var k = bkey(b); if (k && !SERVER["b:" + k]) SERVER["b:" + k] = r; });
    });
  }
  function setLocal(pid, o) { var l = jget(K.local, {}); l[String(pid)] = o; jset(K.local, l); }
  function recOf(it) {
    var pid = String(it && (it.id != null ? it.id : it.pid) || "");
    var loc = pid ? jget(K.local, {})[pid] : null;
    var sr = (pid && SERVER[pid]) || null;
    if (!sr && it && it.b) {
      for (var i = 0; i < it.b.length; i++) { var hit = SERVER["b:" + bkey(it.b[i])]; if (hit) { sr = hit; break; } }
    }
    if (loc && (!sr || String(loc.at || "") > String(sr.at || sr.restored_at || ""))) return loc;
    return sr || null;
  }
  function isHidden(it) {
    if (it && it.nf) return true;
    var r = recOf(it);
    if (!r) return false;
    if (r.status === "restored" || r.status === "returned" || r.status === "kept") return false;
    return r.status === "hidden";
  }
  function markLocal(it, extra) {
    extra = extra || {};
    var pid = it && (it.id != null ? it.id : it.pid);
    if (pid == null) return;
    var ev = { t: "notfound", pid: pid, bc: (it.b && it.b[0]) || "", n: it.n || "", staff: staff() || extra.staff || "", at: nowAt(), source: extra.source || "stock count", app: extra.app || "count" };
    setLocal(pid, { status: "hidden", at: ev.at, staff: ev.staff, n: ev.n, b: it.b || [], pid: pid, source: ev.source });
    if (!extra.silent) send(ev);
  }
  function restore(it, opts) {
    opts = opts || {};
    var pid = it && (it.id != null ? it.id : it.pid);
    var who = (opts.by || staff() || "").trim();
    if (!pid) { if (opts.onDone) opts.onDone(null); return; }
    if (!who) { if (opts.onDone) opts.onDone(null, "Type your name first."); return; }
    var ev = { t: "restore", pid: pid, bc: (it.b && it.b[0]) || "", n: it.n || "", by: who, staff: who, note: opts.note || "", at: nowAt(), source: "manager", app: "count" };
    setLocal(pid, { status: "restored", at: ev.at, restored_at: ev.at, restored_by: who, n: ev.n, b: it.b || [], pid: pid });
    send(ev);
    if (opts.onDone) opts.onDone("restored");
  }
  function records() {
    var by = {}, loc = jget(K.local, {});
    Object.keys(SERVER).forEach(function (k) { if (k.indexOf("b:") !== 0) by[k] = Object.assign({}, SERVER[k]); });
    Object.keys(loc).forEach(function (k) {
      var L = loc[k], cur = by[k];
      if (!cur || String(L.at || "") > String(cur.at || cur.restored_at || "")) by[k] = Object.assign({}, cur || {}, L);
    });
    return Object.keys(by).map(function (k) { return by[k]; });
  }
  window.BirkhillNotFound = { setServer: setServer, isHidden: isHidden, markLocal: markLocal, restore: restore, records: records, recOf: recOf, ukDate: ukDate, esc: esc, staff: staff, flush: flush };
})();
