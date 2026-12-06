/* Customer orders on the shop home. One page, three roles.
   Customer: the order form (from Place a customer order on the sign-in screen).
   Staff: Customer orders on the home screen. Check the order, then Send to owner.
   Owner: the same screen after the owner PIN. Accept or Reject.
   A localhost preview (?preview=1) adds Customer / Staff / Owner buttons so the
   flow can be tried on one computer. That preview does not write to the shop sheet. */
(function () {
  if (window.BirkhillOrderFlow) return;
  var CO = window.BirkhillCustomerOrders;
  var KEY = "birkhill-customer-orders-v1";
  var TOKEN = "birkhill-customer-token";
  var OUT = "birkhill-customer-orders-outbox-v1";
  var ENDPOINT = "https://script.google.com/macros/s/AKfycbz7eKFQN2UbbSA8-4nLzB9crDkQUE5b7_CJ3wnVfqmxODFIfz8G3XNpQ1_igg9SCNJbKg/exec";
  var previewRole = "staff";
  var ownerToken = "";
  var ownerOk = false;
  var draftItems = [{ name: "", qty: 1 }];
  var sending = false;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function nowIso() { return new Date().toISOString(); }
  function preview() { return !!window.BIRKHILL_NO_GATE; }
  function staffName() {
    try {
      var n = (window.BirkhillLogin && BirkhillLogin.name && BirkhillLogin.name()) || localStorage.getItem("birkhill-staff-name") || "";
      n = String(n || "").trim();
      if (n) return n;
    } catch (e) {}
    return preview() ? "Preview staff" : "";
  }
  function productionCustomer() {
    if (preview()) return false;
    try { if (sessionStorage.getItem("birkhill-view") !== "customer") return false; } catch (e) { return false; }
    return !staffName();
  }
  function load() {
    try { var v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function save(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) {}
    try { window.dispatchEvent(new CustomEvent("birkhill-orders")); } catch (e2) {}
    if (window.__bkBadges) window.__bkBadges();
  }
  function customerToken() {
    try {
      var t = localStorage.getItem(TOKEN);
      if (t) return t;
      t = "CT" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      localStorage.setItem(TOKEN, t);
      return t;
    } catch (e) { return "local"; }
  }
  function sheetDay() {
    try { if (window.BirkhillLogin && BirkhillLogin.londonISO) return BirkhillLogin.londonISO().slice(0, 10); } catch (e) {}
    return nowIso().slice(0, 10);
  }
  function queue(order) {
    if (!order || preview() || /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return;
    var q = [];
    try { q = JSON.parse(localStorage.getItem(OUT) || "[]"); } catch (e) { q = []; }
    if (!Array.isArray(q)) q = [];
    q.push({ name: "CUSTORD1: " + JSON.stringify(CO.sheetEvent(order)), photo: "", lines: [{ date: sheetDay(), qty: "0" }] });
    try { localStorage.setItem(OUT, JSON.stringify(q.slice(-80))); } catch (e2) {}
    flush();
  }
  function flush() {
    var q = [];
    try { q = JSON.parse(localStorage.getItem(OUT) || "[]"); } catch (e) { q = []; }
    if (sending || !q.length) return;
    sending = true;
    fetch(ENDPOINT, { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(q[0]) })
      .then(function () {
        var q2 = [];
        try { q2 = JSON.parse(localStorage.getItem(OUT) || "[]"); } catch (e) { q2 = []; }
        if (!Array.isArray(q2)) q2 = [];
        q2.shift();
        try { localStorage.setItem(OUT, JSON.stringify(q2)); } catch (e2) {}
        sending = false; flush();
      })
      .catch(function () { sending = false; setTimeout(flush, 20000); });
  }
  function say(id, text, bad) {
    var el = $(id); if (!el) return;
    el.textContent = text || "";
    el.className = "co-msg" + (text ? (bad ? " bad" : " show") : "");
  }
  function ownerOpen() { return (preview() && previewRole === "owner") || ownerOk; }
  function pill(status) {
    return "<span class='pill p-" + esc(status) + "'>" + esc(CO.statusText(status)) + "</span>";
  }
  function itemLines(order) {
    return (order.items || []).map(function (it) { return esc(it.qty) + " \u00d7 " + esc(it.name); }).join("<br>");
  }
  function card(order, mode) {
    var h = "<article class='order-card'>";
    h += "<div>" + pill(order.status) + " <b>" + esc(order.ref) + "</b></div>";
    h += "<div class='hint'>" + esc(order.customerName) + " \u00b7 " + esc(order.contact) + "</div>";
    h += "<div><b>" + esc(CO.fulfilmentLabel(order.fulfilment)) + "</b>" + (order.note ? " \u2014 " + esc(order.note) : "") + "</div>";
    h += "<div class='co-lines'>" + itemLines(order) + "</div>";
    if (order.reportedBy) h += "<div class='hint'>Sent by " + esc(order.reportedBy) + "</div>";
    if (order.status === "rejected" && order.rejectReason) h += "<div class='hint'>" + esc(order.rejectReason) + "</div>";
    if (mode === "staff" && order.status === "new") {
      h += "<label class='co-check'><input type='checkbox' data-check='" + esc(order.id) + "'> Checked</label>";
      h += "<button type='button' class='act' data-send='" + esc(order.id) + "'>Send to owner</button>";
    }
    if (mode === "owner" && order.status === "reported") {
      h += "<label class='lbl' for='why-" + esc(order.id) + "'>Reason if you reject</label>";
      h += "<input id='why-" + esc(order.id) + "' class='co-reason' type='text' maxlength='200' data-bk-free='1' placeholder='Short reason the customer will see' autocomplete='off'>";
      h += "<div class='decide'><button type='button' class='act ok' data-accept='" + esc(order.id) + "'>Accept</button>";
      h += "<button type='button' class='act bad' data-reject='" + esc(order.id) + "'>Reject</button></div>";
    }
    h += "</article>";
    return h;
  }
  function roleHtml() {
    if (!preview()) return "";
    function b(id, label) {
      return "<button type='button' class='" + (previewRole === id ? "on" : "") + "' data-role='" + id + "'>" + label + "</button>";
    }
    return "<div class='role-switch'>" + b("customer", "Customer") + b("staff", "Staff") + b("owner", "Owner") + "</div><p class='hint'>This computer preview only. On the shop link, a customer taps Place a customer order, staff sign in with their PIN, and the owner uses the owner PIN on this screen.</p>";
  }
  function paintRoles() {
    ["coRole", "repRole"].forEach(function (id) { var el = $(id); if (el) el.innerHTML = roleHtml(); });
  }
  function readItems() {
    var rows = document.querySelectorAll("#coItems .co-item");
    if (!rows.length) return;
    var next = [];
    Array.prototype.forEach.call(rows, function (row) {
      next.push({ name: row.querySelector(".co-name").value, qty: row.querySelector(".co-qty").value });
    });
    draftItems = next;
  }
  function paintItems() {
    var box = $("coItems"); if (!box) return;
    box.innerHTML = draftItems.map(function (it, i) {
      return "<div class='co-item'><input class='co-name' type='text' data-bk-free='1' maxlength='80' placeholder='Item name' value='" + esc(it.name) + "' autocomplete='off'><input class='co-qty' type='number' min='1' max='99' inputmode='numeric' value='" + esc(it.qty) + "' aria-label='Quantity'><button type='button' class='sec' data-remove='" + i + "'>Remove</button></div>";
    }).join("");
  }
  function paintMine() {
    var box = $("coMine"); if (!box || !CO) return;
    var list = CO.forCustomer(load(), customerToken());
    if (!list.length) { box.innerHTML = "<p class='empty'>You have not placed an order on this phone yet.</p>"; return; }
    var latest = list[0];
    var msg = $("coMsg");
    if (msg && msg.textContent && latest && msg.textContent.indexOf(latest.ref) >= 0) {
      say("coMsg", "Order " + latest.ref + ". Status: " + CO.statusText(latest.status) + ".", latest.status === "rejected");
    }
    box.innerHTML = list.map(function (o) {
      return "<article class='order-card'><div>" + pill(o.status) + " <b>" + esc(o.ref) + "</b></div><div class='co-lines'>" + itemLines(o) + "</div><p class='hint'>" + esc(CO.customerBlurb(o)) + "</p></article>";
    }).join("");
  }
  function paintReport() {
    if (!CO) return;
    var list = load();
    var c = CO.counts(list);
    if ($("orderSub")) $("orderSub").textContent = c["new"] + " new, " + c.reported + " reported by staff, " + c.accepted + " accepted, " + c.rejected + " rejected.";
    var owner = ownerOpen();
    var html = "<div id='repRole'></div>";
    if (preview()) {
      html += "<div class='note'>Preview on this computer. Use Customer, Staff and Owner above. Nothing from this preview is sent to the shop sheet.</div>";
    } else if (!owner) {
      html += "<div class='card'><h2>Owner</h2><p class='hint'>Staff send an order here after they have checked it. Enter the owner PIN to accept or reject it. This is the same owner PIN as Staff PIN Management.</p><input id='orderOwnerPin' class='co-pin' type='password' inputmode='numeric' maxlength='4' autocomplete='off' data-bk-free='1' placeholder='Owner PIN' aria-label='Owner PIN'><button type='button' class='act' id='orderOwnerUnlock'>Open owner orders</button><div id='orderOwnerMsg' class='co-msg'></div></div>";
    } else {
      html += "<div class='card'><h2>Owner</h2><p class='hint'>Accept or reject each order staff have sent. The status shows for staff, and for the customer on the phone that placed the order.</p><button type='button' class='sec' id='orderOwnerLock'>Lock owner orders</button></div>";
    }
    if (owner) {
      var waiting = list.filter(function (o) { return o.status === "reported"; });
      html += "<div class='card'><h2>Orders reported by staff</h2>";
      html += waiting.length ? waiting.map(function (o) { return card(o, "owner"); }).join("") : "<p class='empty'>None waiting. When staff tap Send to owner, the order shows here.</p>";
      html += "</div>";
    }
    html += "<div class='card'><h2>All customer orders</h2><p class='hint'>Check a new order, then send it to the owner. The status underneath updates when the owner accepts or rejects it.</p>";
    html += list.length ? list.map(function (o) { return card(o, "staff"); }).join("") : "<p class='empty'>No customer orders yet. A customer places one from this shop home, using Place a customer order on the sign-in screen.</p>";
    html += "</div>";
    $("orderReportBody").innerHTML = html;
    paintRoles();
  }
  function refresh() {
    if ($("customerOrderView") && !$("customerOrderView").classList.contains("hidden")) paintMine();
    if ($("orderReportView") && !$("orderReportView").classList.contains("hidden")) paintReport();
    if (window.__bkBadges) window.__bkBadges();
  }
  function sync() {
    var cust = productionCustomer();
    var hash = location.hash;
    var showCust = false, showReport = false;
    if (cust) showCust = true;
    else if (hash === "#order-report") {
      if (preview() && previewRole === "customer") showCust = true;
      else showReport = true;
    }
    var showRep = !showCust && !showReport && hash === "#reports";
    var showHome = !showCust && !showReport && !showRep;
    if ($("homeView")) $("homeView").classList.toggle("hidden", !showHome);
    if ($("homeHead")) $("homeHead").classList.toggle("hidden", !showHome);
    if ($("repView")) $("repView").classList.toggle("hidden", !showRep);
    if ($("repHead")) $("repHead").classList.toggle("hidden", !showRep);
    if ($("customerOrderView")) $("customerOrderView").classList.toggle("hidden", !showCust);
    if ($("orderReportView")) $("orderReportView").classList.toggle("hidden", !showReport);
    if ($("orderHead")) $("orderHead").classList.toggle("hidden", !(showCust || showReport));
    document.documentElement.classList.toggle("bk-customer", !!cust);
    var nav = document.querySelector(".bk-nav");
    if (nav) nav.style.display = cust ? "none" : "";
    if ($("orderBack")) $("orderBack").classList.toggle("hidden", !!cust);
    if ($("coStaffSignIn")) $("coStaffSignIn").style.display = preview() ? "none" : "";
    if (showCust) {
      if ($("orderTitle")) $("orderTitle").textContent = "Place an order";
      if ($("orderSub")) $("orderSub").textContent = "Staff check it, then the owner accepts or rejects it. The status stays on this phone.";
      paintRoles();
      if ($("coItems") && !$("coItems").children.length) paintItems();
      paintMine();
    }
    if (showReport) {
      if ($("orderTitle")) $("orderTitle").textContent = "Customer orders";
      paintReport();
    }
    window.scrollTo(0, 0);
  }
  function submitOrder() {
    if (!CO) return;
    readItems();
    var res = CO.place(load(), {
      customerName: $("coName").value,
      contact: $("coContact").value,
      fulfilment: $("coFulfil").value,
      note: $("coNote").value,
      items: draftItems
    }, { now: nowIso(), customerToken: customerToken() });
    if (res.error) { say("coMsg", res.error, true); return; }
    save(res.orders);
    queue(res.order);
    draftItems = [{ name: "", qty: 1 }];
    paintItems();
    $("coNote").value = "";
    say("coMsg", "Order " + res.order.ref + " placed. Status: New.", false);
    paintMine();
  }
  function addItem() {
    readItems();
    if (draftItems.length >= 20) { say("coMsg", "An order can have up to 20 items.", true); return; }
    draftItems.push({ name: "", qty: 1 });
    paintItems();
  }
  function removeItem(i) {
    readItems();
    draftItems.splice(i, 1);
    if (!draftItems.length) draftItems.push({ name: "", qty: 1 });
    paintItems();
  }
  function sendOrder(id, btn) {
    var card = btn.closest ? btn.closest(".order-card") : null;
    var box = card ? card.querySelector("input[type=checkbox]") : null;
    if (!box || !box.checked) { say("orderFlash", "Tick Checked on that order before you send it to the owner.", true); return; }
    var res = CO.report(load(), id, staffName(), nowIso());
    if (res.error) { say("orderFlash", res.error, true); return; }
    save(res.orders);
    queue(res.order);
    say("orderFlash", "Sent to the owner. Status: Reported by staff.", false);
    paintReport();
  }
  function acceptOrder(id) {
    var res = CO.accept(load(), id, nowIso());
    if (res.error) { say("orderFlash", res.error, true); return; }
    save(res.orders);
    queue(res.order);
    say("orderFlash", "Accepted. Staff and the customer can see that status.", false);
    paintReport();
  }
  function rejectOrder(id, btn) {
    var card = btn.closest ? btn.closest(".order-card") : null;
    var why = card && card.querySelector(".co-reason") ? card.querySelector(".co-reason").value : "";
    var res = CO.reject(load(), id, why, nowIso());
    if (res.error) { say("orderFlash", res.error, true); return; }
    save(res.orders);
    queue(res.order);
    say("orderFlash", "Rejected. The customer can see the reason on this phone.", false);
    paintReport();
  }
  function unlockOwner() {
    var pin = $("orderOwnerPin");
    var p = pin ? pin.value.trim() : "";
    if (!/^[0-9]{4}$/.test(p)) { say("orderOwnerMsg", "Type the 4-digit owner PIN.", true); return; }
    if (!window.BirkhillLogin || !BirkhillLogin.api) { say("orderOwnerMsg", "The sign-in service is unavailable. Try again in a moment.", true); return; }
    BirkhillLogin.api("/api/shop-apps/owner/login", { method: "POST", body: { pin: p } }).then(function (r) {
      if (r.ok && r.body && r.body.token) {
        ownerToken = r.body.token; ownerOk = true;
        if ($("orderOwnerPin")) $("orderOwnerPin").value = "";
        say("orderFlash", "Owner orders are open on this phone.", false);
        paintReport();
        return;
      }
      say("orderOwnerMsg", (r.body && r.body.error) || "Wrong owner PIN.", true);
    }, function () { say("orderOwnerMsg", "The sign-in service is unavailable. Check the shop connection and try again.", true); });
  }
  function lockOwner() {
    if (ownerToken && window.BirkhillLogin && BirkhillLogin.api) BirkhillLogin.api("/api/shop-apps/logout", { method: "POST", token: ownerToken });
    ownerToken = ""; ownerOk = false;
    say("orderFlash", "Owner orders are locked.", false);
    paintReport();
  }
  function staffSignIn() {
    try { sessionStorage.removeItem("birkhill-view"); } catch (e) {}
    document.documentElement.classList.remove("bk-customer");
    location.href = location.pathname + location.search;
  }
  function goHome() {
    if (history.state && history.state.o) history.back();
    else { history.pushState({}, "", location.pathname + location.search); sync(); }
  }
  function pullPublished() {
    if (preview() || /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return;
    fetch("customer-orders.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d || !Array.isArray(d.orders)) return;
      var cur = load();
      var merged = CO.merge(cur, d.orders);
      if (JSON.stringify(merged) === JSON.stringify(cur)) return;
      save(merged);
      refresh();
    }).catch(function () {});
  }

  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    function hit(sel) { return t.closest(sel); }
    if (hit("#coSubmit")) { submitOrder(); return; }
    if (hit("#coAddItem")) { addItem(); return; }
    if (hit("#coStaffSignIn")) { staffSignIn(); return; }
    if (hit("#orderBack")) { goHome(); return; }
    if (hit("#orderOwnerUnlock")) { unlockOwner(); return; }
    if (hit("#orderOwnerLock")) { lockOwner(); return; }
    if (hit("#tileCustomerOrders")) {
      if (location.hash !== "#order-report") history.pushState({ o: 1 }, "", "#order-report");
      sync();
      return;
    }
    var roleBtn = hit("[data-role]");
    if (roleBtn && preview()) {
      previewRole = roleBtn.getAttribute("data-role");
      say("orderFlash", "", false);
      if (location.hash !== "#order-report") history.pushState({ o: 1 }, "", "#order-report");
      sync();
      return;
    }
    var removeBtn = hit("[data-remove]");
    if (removeBtn) { removeItem(+removeBtn.getAttribute("data-remove")); return; }
    var sendBtn = hit("[data-send]");
    if (sendBtn) { sendOrder(sendBtn.getAttribute("data-send"), sendBtn); return; }
    var acceptBtn = hit("[data-accept]");
    if (acceptBtn) { acceptOrder(acceptBtn.getAttribute("data-accept")); return; }
    var rejectBtn = hit("[data-reject]");
    if (rejectBtn) { rejectOrder(rejectBtn.getAttribute("data-reject"), rejectBtn); return; }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Enter") return;
    var pin = $("orderOwnerPin");
    if (pin && document.activeElement === pin) { e.preventDefault(); unlockOwner(); }
  });

  window.addEventListener("popstate", function () { sync(); });
  window.addEventListener("birkhill-customer", function () { sync(); });
  window.addEventListener("birkhill-orders", function () { refresh(); });
  window.addEventListener("storage", function (e) { if (e.key === KEY) refresh(); });

  window.BirkhillOrderFlow = {
    sync: sync,
    pending: function () {
      var c = CO ? CO.counts(load()) : { "new": 0, reported: 0 };
      var n = c["new"] + c.reported;
      var label = c["new"] ? (c["new"] + " new customer order" + (c["new"] === 1 ? "" : "s")) : (c.reported + " waiting for the owner");
      return { n: n, label: label };
    }
  };

  function start() { sync(); pullPublished(); flush(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
  setInterval(function () { if (!document.hidden) pullPublished(); }, 20000);
})();
