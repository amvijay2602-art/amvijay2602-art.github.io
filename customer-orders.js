/* Birkhill customer orders. ES5.
   Customers place an order. Staff check it and send it to the owner.
   The owner accepts or rejects it. Status is New, Reported by staff, Accepted or Rejected.

   The phone keeps the list in localStorage (birkhill-customer-orders-v1), the same way
   messages keep a local copy. A change is also queued as a CUSTORD1 row for the
   Camera Entries sheet (the same Apps Script as the other shop apps). Nothing here
   orders from a supplier or changes the till.

   Other phones pick up customer-orders.json when the shop computer publishes it,
   in the same way they pick up messages.json. Until that file exists, the list
   on this phone is the one the screen shows. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BirkhillCustomerOrders = api;
})(typeof window !== "undefined" ? window : this, function () {
  var STATUS_TEXT = {
    "new": "New",
    reported: "Reported by staff",
    accepted: "Accepted",
    rejected: "Rejected"
  };

  function clean(s, max) {
    return String(s == null ? "" : s).trim().replace(/\s+/g, " ").slice(0, max);
  }
  function statusText(status) { return STATUS_TEXT[status] || ""; }
  function fulfilmentLabel(v) { return v === "delivery" ? "Delivery" : "Pickup"; }
  function contactOk(s) {
    var t = String(s || "").trim();
    var digits = t.replace(/\D/g, "");
    if (digits.length >= 7 && digits.length <= 15) return true;
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t);
  }
  function validate(input) {
    input = input || {};
    var customerName = clean(input.customerName, 80);
    var contact = String(input.contact == null ? "" : input.contact).trim().slice(0, 80);
    var fulfilment = input.fulfilment === "delivery" ? "delivery" : (input.fulfilment === "pickup" ? "pickup" : "");
    var note = String(input.note == null ? "" : input.note).trim().slice(0, 300);
    if (!customerName) return { error: "Enter the customer name." };
    if (!contactOk(contact)) return { error: "Enter a phone number or email so the shop can reach you." };
    if (!fulfilment) return { error: "Choose pickup or delivery." };
    var items = [];
    var raw = input.items || [];
    for (var i = 0; i < raw.length; i++) {
      var name = clean(raw[i] && raw[i].name, 80);
      var qty = Math.round(Number(raw[i] && raw[i].qty));
      if (!name && !(qty > 0)) continue;
      if (!name) return { error: "Each item needs a name." };
      if (!isFinite(qty) || qty < 1 || qty > 99) return { error: "Quantity must be a whole number from 1 to 99." };
      items.push({ name: name, qty: qty });
    }
    if (!items.length) return { error: "Add at least one item." };
    if (items.length > 20) return { error: "An order can have up to 20 items." };
    return { customerName: customerName, contact: contact, fulfilment: fulfilment, note: note, items: items };
  }
  function makeRef() {
    var chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    var s = "C";
    for (var i = 0; i < 3; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  }
  function copy(order, patch) {
    var next = {};
    for (var k in order) if (Object.prototype.hasOwnProperty.call(order, k)) next[k] = order[k];
    for (var p in patch) if (Object.prototype.hasOwnProperty.call(patch, p)) next[p] = patch[p];
    return next;
  }
  function place(list, input, meta) {
    var v = validate(input);
    if (v.error) return { error: v.error, orders: list || [] };
    meta = meta || {};
    var now = meta.now || new Date().toISOString();
    var id = meta.id || ("CO" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
    var order = {
      id: id,
      ref: meta.ref || makeRef(),
      customerToken: meta.customerToken || "",
      customerName: v.customerName,
      contact: v.contact,
      fulfilment: v.fulfilment,
      note: v.note,
      items: v.items,
      status: "new",
      createdAt: now,
      updatedAt: now,
      reportedBy: "",
      reportedAt: "",
      decidedAt: "",
      rejectReason: ""
    };
    return { order: order, orders: [order].concat(list || []) };
  }
  function change(list, id, fn) {
    var found = false, error = "", order = null;
    var next = (list || []).map(function (o) {
      if (!o || o.id !== id) return o;
      found = true;
      var r = fn(o);
      if (r.error) { error = r.error; return o; }
      order = r.order;
      return order;
    });
    if (!found) return { error: "That order is not on this phone.", orders: list || [] };
    if (error) return { error: error, orders: list || [] };
    return { order: order, orders: next };
  }
  function report(list, id, staffName, now) {
    var name = clean(staffName, 80);
    return change(list, id, function (o) {
      if (o.status !== "new") return { error: "Only a new order can be sent to the owner." };
      if (!name) return { error: "Sign in so the owner can see who checked this order." };
      var at = now || new Date().toISOString();
      return { order: copy(o, { status: "reported", reportedBy: name, reportedAt: at, updatedAt: at }) };
    });
  }
  function accept(list, id, now) {
    return change(list, id, function (o) {
      if (o.status !== "reported") return { error: "The owner can accept an order only after staff have sent it." };
      var at = now || new Date().toISOString();
      return { order: copy(o, { status: "accepted", decidedAt: at, updatedAt: at, rejectReason: "" }) };
    });
  }
  function reject(list, id, reason, now) {
    var why = String(reason == null ? "" : reason).trim().slice(0, 200);
    return change(list, id, function (o) {
      if (o.status !== "reported") return { error: "The owner can reject an order only after staff have sent it." };
      if (why.length < 3) return { error: "Write a short reason. The customer will see it." };
      var at = now || new Date().toISOString();
      return { order: copy(o, { status: "rejected", decidedAt: at, updatedAt: at, rejectReason: why }) };
    });
  }
  function forCustomer(list, token) {
    if (!token) return [];
    return (list || []).filter(function (o) { return o && o.customerToken === token; });
  }
  function counts(list) {
    var c = { "new": 0, reported: 0, accepted: 0, rejected: 0 };
    (list || []).forEach(function (o) { if (o && c[o.status] != null) c[o.status]++; });
    return c;
  }
  function merge(local, remote) {
    var by = {};
    (local || []).forEach(function (o) { if (o && o.id) by[o.id] = o; });
    (remote || []).forEach(function (o) {
      if (!o || !o.id) return;
      var cur = by[o.id];
      if (!cur || String(o.updatedAt || "") >= String(cur.updatedAt || "")) by[o.id] = o;
    });
    return Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) {
      return String(a.createdAt || "") < String(b.createdAt || "") ? 1 : (String(a.createdAt || "") > String(b.createdAt || "") ? -1 : 0);
    });
  }
  function customerBlurb(order) {
    if (!order) return "";
    if (order.status === "new") return "New. The shop has your order. Staff still need to check it.";
    if (order.status === "reported") return "Reported by staff" + (order.reportedBy ? " (" + order.reportedBy + ")" : "") + ". Waiting for the owner.";
    if (order.status === "accepted") return "Accepted. The shop will get this ready.";
    if (order.status === "rejected") return "Rejected." + (order.rejectReason ? " " + order.rejectReason : "");
    return statusText(order.status);
  }
  function sheetEvent(order) {
    order = order || {};
    return {
      t: "customer_order",
      id: order.id,
      ref: order.ref,
      status: order.status,
      customerName: order.customerName,
      contact: order.contact,
      fulfilment: order.fulfilment,
      note: order.note,
      items: order.items,
      customerToken: order.customerToken,
      reportedBy: order.reportedBy || "",
      reportedAt: order.reportedAt || "",
      decidedAt: order.decidedAt || "",
      rejectReason: order.rejectReason || "",
      createdAt: order.createdAt,
      updatedAt: order.updatedAt
    };
  }

  return {
    STATUS_TEXT: STATUS_TEXT,
    statusText: statusText,
    fulfilmentLabel: fulfilmentLabel,
    validate: validate,
    place: place,
    report: report,
    accept: accept,
    reject: reject,
    forCustomer: forCustomer,
    counts: counts,
    merge: merge,
    customerBlurb: customerBlurb,
    sheetEvent: sheetEvent
  };
});
