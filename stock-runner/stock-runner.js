/* Birkhill Stock Runner (TEST, 24 Dec 2026). Read and report only.
   Never posts Stock In, never changes the till, never merges, renames or deletes
   products, and never writes stock data. Missing figures stay blank. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BirkhillStockRunner = api;
})(typeof window !== "undefined" ? window : this, function () {
  var LONG_UNSOLD_DAYS = 90;
  var COVER_DAYS = 7;
  var MARGIN_MIN = 0.25;
  var SYNC_STALE_MS = 3 * 3600 * 1000;
  var DRAFT_STATUSES = { draft: 1, local: 1, needs_fix: 1, pending_approval: 1, approved: 1, sending: 1, till_draft: 1, recorded: 1 };
  var FINISHED_JOB = { finished: 1, till_draft: 1, posted: 1 };

  function finite(v) {
    var n = typeof v === "number" ? v : (v === "" || v == null ? NaN : Number(v));
    return typeof n === "number" && isFinite(n) ? n : null;
  }
  function round2(n) { return Math.round(n * 100) / 100; }
  function money(n) {
    var v = finite(n);
    return v == null ? "" : "\u00a3" + v.toFixed(2);
  }
  function digits(s) { return String(s || "").replace(/\D/g, ""); }
  function bkey(s) { return digits(s).replace(/^0+/, ""); }
  function normName(s) { return String(s || "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim(); }
  function londonDay(d) {
    d = d || new Date();
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  }
  function daysBetween(a, b) {
    if (!a || !b) return null;
    var da = Date.parse(String(a).slice(0, 10) + "T12:00:00Z");
    var db = Date.parse(String(b).slice(0, 10) + "T12:00:00Z");
    if (isNaN(da) || isNaN(db)) return null;
    return Math.round((da - db) / 86400000);
  }
  function parseDay(v) {
    if (!v) return "";
    var s = String(v);
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    var m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/.exec(s);
    if (!m) return "";
    var y = m[3].length === 2 ? "20" + m[3] : m[3];
    return y + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[1]).slice(-2);
  }
  function unavailable(reason) {
    return { available: false, note: reason || "Data is not available.", rows: [], counts: {} };
  }
  function ok(rows, counts, note) {
    return { available: true, note: note || "", rows: rows || [], counts: counts || {} };
  }

  function productsFromStockin(PR) {
    var out = [];
    ((PR && PR.p) || []).forEach(function (a) {
      if (!a) return;
      out.push({
        id: a[0], name: a[1], size: a[2], barcodes: a[3] || [], stock: finite(a[4]),
        cost: finite(a[5]), price: finite(a[6]), vat: a[7], upc: finite(a[8]),
        case_cost: finite(a[9]), pic: a[10], last_delivery: a[11] || "", last_sale: a[12] || "",
        last_case_cost: finite(a[13]), last_upc: finite(a[14]), supplier: a[15]
      });
    });
    return out;
  }
  function productsFromCount(SC) {
    var out = [];
    ((SC && SC.departments) || []).forEach(function (d) {
      (d.items || []).forEach(function (it) {
        out.push({
          id: it.id, name: it.n, size: it.s || "", barcodes: it.b || [], stock: finite(it.q),
          cost: finite(it.c), price: finite(it.p), vat: it.vat, last_sale: it.ls || "",
          dept: it.t || d.name || d.key, discontinued: it.st === "D"
        });
      });
    });
    return out;
  }
  function productIndex(list) {
    var byId = {}, byBc = {};
    (list || []).forEach(function (p) {
      if (p.id != null) byId[String(p.id)] = p;
      (p.barcodes || []).forEach(function (b) {
        var k = bkey(b);
        if (k && !byBc[k]) byBc[k] = p;
      });
    });
    return { byId: byId, byBc: byBc, list: list || [] };
  }
  function tillQty(till, barcode) {
    if (!till || !till.stock) return null;
    var code = digits(barcode);
    if (!code) return null;
    if (Object.prototype.hasOwnProperty.call(till.stock, code)) return finite(till.stock[code]);
    if (code.length === 12 && Object.prototype.hasOwnProperty.call(till.stock, "0" + code)) return finite(till.stock["0" + code]);
    if (code.length === 13 && code.charAt(0) === "0" && Object.prototype.hasOwnProperty.call(till.stock, code.slice(1))) return finite(till.stock[code.slice(1)]);
    return null;
  }
  function salesMap(supmap) {
    var m = (supmap && supmap.m) || {};
    return m;
  }
  function salesOf(map, pid) {
    var row = map[String(pid)];
    if (!row) return { sold7: null, sold28: null, pack: null };
    return { sold7: finite(row[3]), sold28: finite(row[4]), pack: finite(row[2]), supplier: row[0], cost: finite(row[1]) };
  }

  function docStatus(d) { return (d && (d.localStatus || d.status)) || "draft"; }
  function isDraftDoc(d) { return !!DRAFT_STATUSES[docStatus(d)]; }
  function invNos(d) {
    var s = String((d && d.ref) || "") + " " + String(((d && d.scan) || {}).inv_no || "") + " " + String((d && d.invoice) || "");
    return s.match(/[A-Z0-9-]{5,}/gi) || [];
  }
  function lineExpected(l) {
    if (l.exp != null && l.exp !== "") return finite(l.exp);
    if (l.expected != null) return finite(l.expected);
    if (l.expected_units != null) return finite(l.expected_units);
    return null;
  }
  function lineReceived(l) {
    if (l.rcv != null && l.rcv !== "") return finite(l.rcv);
    if (l.received != null) return finite(l.received);
    return null;
  }
  function docTotalEx(d) {
    var t = 0, any = false;
    ((d && d.lines) || []).forEach(function (l) {
      if (l.leave_out || !l.pid) return;
      var upc = finite(l.upc), rcv = finite(l.rcv), dmg = finite(l.damaged) || 0, cc = finite(l.case_cost);
      if (upc && rcv != null && cc != null) { t += (cc / upc) * (rcv * upc - dmg); any = true; }
    });
    return any ? round2(t) : null;
  }
  function invoiceTotalEx(d, invFile) {
    var scan = (d && d.scan) || {};
    var totals = scan.totals || {};
    var keys = ["goods", "goods_ex", "net", "ex_vat", "subtotal", "goods_total"];
    for (var i = 0; i < keys.length; i++) {
      var v = finite(totals[keys[i]]);
      if (v != null) return v;
    }
    if (finite(scan.sum) != null) return finite(scan.sum);
    if (invFile) {
      var t2 = invFile.totals || {};
      for (var j = 0; j < keys.length; j++) {
        var v2 = finite(t2[keys[j]]);
        if (v2 != null) return v2;
      }
      if (finite(invFile.sum) != null) return finite(invFile.sum);
      if (finite(invFile.total_ex) != null) return finite(invFile.total_ex);
    }
    return null;
  }

  function fn1(data) {
    var SI = data.stockin;
    if (!SI) return unavailable("Delivery and invoice data is not available.");
    var rows = [];
    (SI.docs || []).forEach(function (d) {
      (d.lines || []).forEach(function (l) {
        if (l.leave_out) return;
        var exp = lineExpected(l), rcv = lineReceived(l);
        if (exp == null && rcv == null) return;
        var flag = "";
        if (exp != null && (rcv == null || rcv === 0) && exp > 0) flag = "missing";
        else if (exp != null && rcv != null && rcv < exp) flag = "short";
        else if (exp != null && rcv != null && rcv > exp) flag = "extra";
        else if (exp == null && rcv != null && rcv > 0) flag = "extra";
        if (!flag) return;
        rows.push({
          source: "Stock In draft", supplier: d.supplier || d.sid || "", invoice: d.ref || ((d.scan || {}).inv_no) || "",
          name: l.name || l.inv_name || "", barcode: l.bc || "", expected: exp, received: rcv, flag: flag, status: docStatus(d)
        });
      });
    });
    var D = SI.deliveries || {};
    [].concat(D.ready || [], D.active || [], D.history || []).forEach(function (job) {
      var checks = ((job.job || {}).data || {}).checks || {};
      var extras = ((job.job || {}).data || {}).extras || [];
      (job.lines || []).forEach(function (l) {
        if (l.state && l.state !== "expected") return;
        var c = checks[String(l.n)];
        var exp = finite(l.expected_units);
        if (!c) return;
        var got = c.s === "received" ? exp : (c.s === "missing" ? 0 : finite(c.q));
        var flag = "";
        if (c.s === "missing" || got === 0) flag = "missing";
        else if (exp != null && got != null && got < exp) flag = "short";
        else if (exp != null && got != null && got > exp) flag = "extra";
        if (!flag) return;
        rows.push({
          source: "Delivery check", supplier: job.supplier || "", invoice: job.invoice_no || job.delivery_note_no || "",
          name: l.name || "", barcode: l.bc || l.barcode || "", expected: exp, received: got, flag: flag,
          status: ((job.job || {}).status) || ""
        });
      });
      extras.forEach(function (x) {
        rows.push({
          source: "Delivery check", supplier: job.supplier || "", invoice: job.invoice_no || "",
          name: x.name || "", barcode: x.bc || x.barcode || "", expected: 0, received: finite(x.q || x.qty),
          flag: "extra", status: ((job.job || {}).status) || ""
        });
      });
    });
    (SI.invoice_checks || []).forEach(function (c) {
      (c.missing || c.short || c.extra || []).forEach(function () {});
      ["missing", "short", "extra"].forEach(function (flag) {
        (c[flag] || []).forEach(function (l) {
          rows.push({
            source: "Invoice check", supplier: c.supplier || "", invoice: c.invoice || c.inv_no || "",
            name: l.name || l.desc || "", barcode: l.bc || l.barcode || "", expected: finite(l.expected || l.exp),
            received: finite(l.received || l.rcv), flag: flag, status: c.status || ""
          });
        });
      });
    });
    return ok(rows, { flagged: rows.length, missing: rows.filter(function (r) { return r.flag === "missing"; }).length, short: rows.filter(function (r) { return r.flag === "short"; }).length, extra: rows.filter(function (r) { return r.flag === "extra"; }).length },
      "Compared delivery receipts with invoice or order quantities already stored in the Deliveries app. Nothing was changed.");
  }

  function fn2(data) {
    var SI = data.stockin;
    if (!SI) return unavailable("Delivery job data is not available.");
    var D = SI.deliveries;
    if (!D) return unavailable("Finished delivery jobs are not in the current Deliveries data.");
    var docs = SI.docs || [];
    var tillDrafts = SI.till_drafts || [];
    var rows = [];
    [].concat(D.history || [], D.ready || [], D.active || []).forEach(function (job) {
      var st = ((job.job || {}).status) || "";
      if (!FINISHED_JOB[st] && st !== "finished") return;
      var inv = String(job.invoice_no || job.delivery_note_no || job.order_no || "");
      var doc = job.doc || null;
      if (!doc) {
        doc = docs.filter(function (d) {
          var refs = invNos(d).join(" ");
          return inv && refs.indexOf(inv) >= 0;
        })[0] || null;
      }
      var till = tillDrafts.filter(function (t) {
        var ref = String(t.ref || "") + " " + String(t.supplier_ref || "");
        return inv && ref.indexOf(inv) >= 0;
      })[0] || null;
      var reached = !!(doc || till || (job.doc && (job.doc.status === "till_draft" || job.doc.id)));
      if (reached) return;
      rows.push({
        supplier: job.supplier || "", order: job.order_no || "", invoice: job.invoice_no || "",
        delivery_note: job.delivery_note_no || "", finished_by: ((job.job || {}).finished_by) || "",
        finished_at: ((job.job || {}).finished_at) || "", status: st,
        note: "Finished delivery job has no draft Stock In in the current data. A draft is made only after staff finish the delivery job, and it is never posted to the till from here."
      });
    });
    return ok(rows, { missing_drafts: rows.length, finished_jobs: [].concat(D.history || []).length },
      "Checked finished delivery jobs against draft Stock In records. This page does not create or post a Stock In.");
  }

  function fn3(data) {
    var SI = data.stockin;
    if (!SI) return unavailable("Stock In draft data is not available.");
    var groups = {};
    (SI.docs || []).forEach(function (d) {
      if (!isDraftDoc(d) && docStatus(d) !== "till_draft") return;
      var keys = invNos(d);
      var key = keys[0] || String(d.ref || d.id);
      if (!groups[key]) groups[key] = [];
      groups[key].push({ id: d.id, ref: d.ref || "", supplier: d.supplier || d.sid || "", status: docStatus(d), updated: d.updated || d.created || "" });
    });
    (SI.till_drafts || []).forEach(function (t) {
      var key = String(t.supplier_ref || t.ref || t.id);
      var hit = Object.keys(groups).filter(function (k) { return key.indexOf(k) >= 0 || k.indexOf(key) >= 0; })[0] || key;
      if (!groups[hit]) groups[hit] = [];
      groups[hit].push({ id: "till-" + t.id, ref: t.ref || t.supplier_ref || "", supplier: t.supplier || "", status: "till_draft", updated: t.date || "" });
    });
    var rows = [];
    Object.keys(groups).forEach(function (k) {
      if (groups[k].length < 2) return;
      rows.push({ invoice: k, count: groups[k].length, drafts: groups[k] });
    });
    return ok(rows, { duplicate_groups: rows.length }, "Looked for more than one draft with the same invoice or reference. Nothing was merged or deleted.");
  }

  function fn4(data) {
    var SI = data.stockin;
    if (!SI) return unavailable("Stock In draft data is not available.");
    var invFiles = data.invoices || {};
    var rows = [];
    var missingTotals = 0;
    (SI.docs || []).forEach(function (d) {
      if (!isDraftDoc(d) && docStatus(d) !== "till_draft") return;
      var draftTotal = docTotalEx(d);
      var inv = invoiceTotalEx(d, invFiles[d.id] || invFiles[d.invoice_id] || null);
      if (draftTotal == null && inv == null) { missingTotals++; return; }
      var diff = (draftTotal != null && inv != null) ? round2(draftTotal - inv) : null;
      rows.push({
        id: d.id, supplier: d.supplier || d.sid || "", invoice: d.ref || ((d.scan || {}).inv_no) || "",
        status: docStatus(d), draft_total_ex_vat: draftTotal, invoice_total_ex_vat: inv, difference: diff,
        match: diff == null ? "invoice total not available" : (Math.abs(diff) < 0.05 ? "match" : "does not match")
      });
    });
    if (!rows.length && missingTotals) return unavailable("Draft Stock In lines or supplier invoice totals are not available, so totals cannot be compared.");
    var note = "Compared draft Stock In totals with supplier invoice totals already stored in the app.";
    if (missingTotals) note += " " + missingTotals + " draft(s) had no usable totals.";
    return ok(rows, { compared: rows.length, mismatches: rows.filter(function (r) { return r.match === "does not match"; }).length, missing_invoice_total: rows.filter(function (r) { return r.invoice_total_ex_vat == null; }).length }, note);
  }

  function allProducts(data) {
    var a = productsFromStockin(data.stockin_products);
    if (a.length) return a;
    return productsFromCount(data.stockcount);
  }

  function fn5(data) {
    var products = allProducts(data);
    var till = data.till_stock;
    if (!products.length && !(till && till.stock)) return unavailable("Till stock figures are not available.");
    var sales = salesMap(data.supmap);
    var rows = [];
    products.forEach(function (p) {
      if (p.discontinued) return;
      var q = p.stock;
      if (q == null && p.barcodes && p.barcodes[0]) q = tillQty(till, p.barcodes[0]);
      if (q == null) return;
      var s = salesOf(sales, p.id);
      var cover = (s.sold7 != null && s.sold7 > 0) ? (q / (s.sold7 / 7)) : null;
      var flag = "";
      if (q <= 0) flag = q < 0 ? "negative" : "zero";
      else if (cover != null && cover < COVER_DAYS) flag = "low";
      else if (cover == null && q > 0 && q <= 2 && s.sold7 == null) return;
      if (!flag) return;
      rows.push({ name: p.name, barcode: (p.barcodes || [])[0] || "", stock: q, sold_7d: s.sold7, cover_days: cover == null ? null : round2(cover), flag: flag });
    });
    if (!products.length && till && till.stock) {
      Object.keys(till.stock).forEach(function (bc) {
        var q = finite(till.stock[bc]);
        if (q == null || q > 0) return;
        rows.push({ name: "", barcode: bc, stock: q, sold_7d: null, cover_days: null, flag: q < 0 ? "negative" : "zero" });
      });
    }
    rows.sort(function (a, b) { return (a.stock || 0) - (b.stock || 0); });
    var lowNote = data.supmap ? "Low means till stock covers less than 7 days of the last 7 days of sales." : "Sales for a 7-day cover check are not available, so only zero and negative till stock are listed.";
    return ok(rows, { zero: rows.filter(function (r) { return r.flag === "zero"; }).length, negative: rows.filter(function (r) { return r.flag === "negative"; }).length, low: rows.filter(function (r) { return r.flag === "low"; }).length },
      lowNote + " Nothing was ordered.");
  }

  function fn6(data) {
    var orders = data.orders;
    var products = allProducts(data);
    var sales = salesMap(data.supmap);
    var rows = [];
    if (orders && Array.isArray(orders.lines) && orders.lines.length) {
      orders.lines.forEach(function (l) {
        rows.push({
          name: l.name, barcode: l.barcode || "", stock: finite(l.stock), sold_per_day: finite(l.sold_per_day),
          suggested_qty: finite(l.qty), unit: l.unit || "case", supplier: l.usual_supplier || l.supplier || "",
          source: "orders list"
        });
      });
      return ok(rows, { suggestions: rows.length }, "Suggested quantities come from the existing order list, which uses recent sales. Nothing is ordered from this page.");
    }
    if (!products.length) return unavailable("Recent sales and stock figures needed to suggest order quantities are not available.");
    if (!data.supmap) return unavailable("Recent sales figures are not available, so order quantities cannot be suggested.");
    products.forEach(function (p) {
      if (p.discontinued) return;
      var s = salesOf(sales, p.id);
      if (s.sold7 == null) return;
      var stock = p.stock == null ? 0 : p.stock;
      var need = s.sold7 - stock;
      if (need <= 0) return;
      var pack = s.pack && s.pack > 0 ? s.pack : 1;
      var cases = Math.ceil(need / pack - 1e-9);
      rows.push({
        name: p.name, barcode: (p.barcodes || [])[0] || "", stock: stock, sold_7d: s.sold7,
        suggested_qty: cases, unit: pack > 1 ? "case" : "unit", pack: pack, source: "till sales"
      });
    });
    return ok(rows, { suggestions: rows.length }, "Suggested quantity covers 7 days of recent sales, minus current till stock, rounded up to whole packs. Nothing is ordered.");
  }

  function priceFromOrders(orders, field) {
    var rows = [];
    if (!orders) return rows;
    [].concat(orders.lines || [], orders.catalog || []).forEach(function (l) {
      var v = finite(l[field]);
      if (v == null) return;
      rows.push({ name: l.name, barcode: l.barcode || "", price: v });
    });
    return rows;
  }
  function fn7(data) {
    var suppliers = {
      booker: { name: "Booker", prices: [] },
      parfetts: { name: "Parfetts", prices: [] },
      dhamecha: { name: "Dhamecha", prices: [] },
      pound: { name: "Pound Wholesale", prices: [] }
    };
    var orders = data.orders;
    priceFromOrders(orders, "parfetts_case_ex_vat").forEach(function (r) { suppliers.parfetts.prices.push(r); });
    priceFromOrders(orders, "dhamecha_case_ex_vat").forEach(function (r) { suppliers.dhamecha.prices.push(r); });
    priceFromOrders(orders, "booker_case_ex_vat").forEach(function (r) { suppliers.booker.prices.push(r); });
    var SI = data.stockin || {};
    (SI.booker_recent || []).forEach(function (r) {
      var price = finite(r.case_cost || r.price || r[3]);
      if (price == null) return;
      suppliers.booker.prices.push({ name: r.name || r.desc || r[1] || "", barcode: r.bc || r.barcode || r[0] || "", price: price });
    });
    var D = SI.deliveries || {};
    [].concat(D.ready || [], D.active || [], D.history || []).forEach(function (job) {
      if (!/pound/i.test(job.supplier || "")) return;
      (job.lines || []).forEach(function (l) {
        var price = finite(l.unit_price || l.case_cost);
        if (price == null) return;
        suppliers.pound.prices.push({ name: l.name || "", barcode: l.bc || l.barcode || "", price: price });
      });
    });
    (SI.docs || []).forEach(function (d) {
      var sid = String(d.sid || "");
      var bucket = sid === "SUP-006" ? suppliers.booker : sid === "SUP-001" ? suppliers.parfetts : sid === "SUP-002" ? suppliers.dhamecha : sid === "SUP-010" ? suppliers.pound : null;
      if (!bucket) return;
      (d.lines || []).forEach(function (l) {
        var price = finite(l.case_cost);
        if (price == null) return;
        bucket.prices.push({ name: l.name || l.inv_name || "", barcode: l.bc || "", price: price });
      });
    });
    var wholesale = data.wholesale;
    if (wholesale && wholesale.runs && wholesale.runs[0] && wholesale.runs[0].files) {
      /* report files exist, but line prices live in the encrypted spreadsheets; this page uses JSON prices already in the app */
    }
    var byBc = {};
    Object.keys(suppliers).forEach(function (id) {
      suppliers[id].available = suppliers[id].prices.length > 0;
      suppliers[id].prices.forEach(function (p) {
        var k = bkey(p.barcode) || ("n:" + normName(p.name));
        if (!k || k === "n:") return;
        if (!byBc[k]) byBc[k] = { name: p.name, barcode: p.barcode, booker: null, parfetts: null, dhamecha: null, pound: null };
        if (byBc[k][id] == null || p.price < byBc[k][id]) byBc[k][id] = p.price;
        if (!byBc[k].name && p.name) byBc[k].name = p.name;
      });
    });
    var rows = Object.keys(byBc).map(function (k) { return byBc[k]; }).filter(function (r) {
      var n = 0;
      ["booker", "parfetts", "dhamecha", "pound"].forEach(function (id) { if (r[id] != null) n++; });
      return n >= 1;
    });
    var missing = Object.keys(suppliers).filter(function (id) { return !suppliers[id].available; }).map(function (id) { return suppliers[id].name; });
    if (!rows.length) {
      return unavailable("Wholesale prices for Booker, Parfetts, Dhamecha and Pound Wholesale are not available in the current app data." + (wholesale ? " A wholesale compare report exists, but its line prices are not in a readable JSON file on this page." : ""));
    }
    var note = "Compared case or unit prices already stored in the order list, invoices and delivery checks. Same barcode only. Nothing was ordered.";
    if (missing.length) note += " No prices in the current data for: " + missing.join(", ") + ".";
    return ok(rows, { compared: rows.length, missing_suppliers: missing }, note);
  }

  function unitCost(p) {
    if (p.cost != null) return p.cost;
    if (p.case_cost != null && p.upc) return p.case_cost / p.upc;
    return null;
  }
  function sellExVat(p) {
    if (p.price == null) return null;
    var vat = finite(p.vat);
    if (vat == null) return p.price;
    return p.price / (1 + vat / 100);
  }
  function fn8(data) {
    var products = allProducts(data);
    if (!products.length) return unavailable("Selling prices and costs are not available.");
    var rows = [];
    var skipped = 0;
    products.forEach(function (p) {
      if (p.discontinued) return;
      var cost = unitCost(p), sell = sellExVat(p);
      if (cost == null || sell == null || sell <= 0) { skipped++; return; }
      var margin = (sell - cost) / sell;
      if (margin >= MARGIN_MIN) return;
      rows.push({ name: p.name, barcode: (p.barcodes || [])[0] || "", cost: round2(cost), sell_ex_vat: round2(sell), margin_pct: round2(margin * 100), flag: "under 25%" });
    });
    rows.sort(function (a, b) { return a.margin_pct - b.margin_pct; });
    if (!rows.length && skipped === products.length) return unavailable("Cost or selling price is missing on the till products, so margins cannot be checked.");
    return ok(rows, { under_25: rows.length, skipped_missing_price: skipped }, "Margin is profit as a share of the selling price before VAT, the same rule as the shop price calculator. Items under 25% are flagged. Prices were not changed.");
  }

  function fn9(data) {
    var today = data.today || londonDay();
    var warn = { short: 7, urgent: 3 };
    var DC = data.datecheck;
    if (DC && DC.settings) {
      var s = Array.isArray(DC.settings) ? DC.settings[0] : DC.settings;
      if (s && s.short) warn.short = +s.short;
      if (s && s.urgent != null) warn.urgent = +s.urgent;
    }
    var rows = [];
    function add(name, bc, date, qty, kind, src) {
      var day = parseDay(date);
      if (!day) return;
      var left = daysBetween(day, today);
      if (left == null) return;
      if (left > warn.short) return;
      rows.push({ name: name || "", barcode: bc || "", use_by: day, qty: qty, days_left: left, kind: kind || "use-by", source: src, flag: left < 0 ? "expired" : (left <= warn.urgent ? "urgent" : "soon") });
    }
    if (DC) {
      (DC.records || []).forEach(function (r) {
        (r.batches || []).forEach(function (b) { add(r.name, r.bc, b.d, b.q, b.k || r.dtype, "date check"); });
        if (r.use_by) add(r.name, r.bc, r.use_by, r.qty, r.dtype, "date check");
      });
      Object.keys(DC.last_checks || {}).forEach(function (k) {
        var r = DC.last_checks[k] || {};
        (r.batches || []).forEach(function (b) { add(r.name, r.bc, b.d, b.q, b.k || r.dtype, "date check"); });
      });
    }
    var fifo = data.date_fifo || (DC && DC.date_fifo) || {};
    Object.keys(fifo).forEach(function (k) {
      var v = fifo[k];
      if (!v) return;
      if (Array.isArray(v)) v.forEach(function (b) { add(v.name || k, v.bc || "", b.d || b.date || b, b.q, b.k, "date fifo"); });
      else if (v.d || v.date || v.use_by) add(v.name || k, v.bc || "", v.d || v.date || v.use_by, v.q, v.k, "date fifo");
    });
    var jobs = data.jobs;
    ((jobs && jobs.short_dates) || []).forEach(function (x) { add(x.name || x.n, x.bc || x.b, x.use_by, x.qty, "use-by", "jobs"); });
    var reports = data.reports;
    ((((reports || {}).camera || {}).date_checks) || []).forEach(function (r) { add(r.name, r.barcode, r.use_by, r.qty, "use-by", "today's scans"); });
    if (!DC && !data.date_fifo && !(jobs && jobs.short_dates) && !(reports && reports.camera)) {
      return unavailable("Use-by dates are not available in the current app data.");
    }
    rows.sort(function (a, b) { return a.days_left - b.days_left; });
    return ok(rows, { flagged: rows.length, expired: rows.filter(function (r) { return r.flag === "expired"; }).length },
      "Flagged items with " + warn.short + " days or fewer left, using the shop date-check warning period. Dates were not changed.");
  }

  function fn10(data) {
    var sessions = data.sessions;
    var till = data.till_stock;
    var products = productIndex(allProducts(data));
    if (!sessions) return unavailable("Stock count sessions are not available.");
    var finished = sessions.finished || sessions.reports || sessions.sessions || [];
    if (!Array.isArray(finished) || !finished.length) {
      if (sessions.open && sessions.open.length) return ok([], { compared: 0 }, "No finished stock counts are in the current data. Open counts are not compared.");
      return unavailable("Finished stock counts are not available.");
    }
    var rows = [];
    finished.forEach(function (f) {
      var lines = f.checked || f.diffs || f.lines || f.items || [];
      if (!lines.length && f.res) {
        Object.keys(f.res).forEach(function (id) {
          var r = f.res[id];
          if (!r || r.status !== "counted") return;
          lines.push({ id: id, n: r.name, b: r.code, till: r.till, cnt: r.count });
        });
      }
      lines.forEach(function (l) {
        var counted = finite(l.cnt != null ? l.cnt : l.count);
        var tillThen = finite(l.till);
        var bc = l.b || l.barcode || "";
        var now = bc ? tillQty(till, bc) : null;
        if (now == null && l.id && products.byId[String(l.id)]) now = products.byId[String(l.id)].stock;
        if (counted == null) return;
        var compareTo = now != null ? now : tillThen;
        if (compareTo == null) return;
        if (counted === compareTo) return;
        rows.push({
          dept: f.dept || f.name || "", name: l.n || l.name || "", barcode: bc,
          counted: counted, till_at_count: tillThen, till_now: now, difference: counted - compareTo
        });
      });
    });
    return ok(rows, { differences: rows.length, counts: finished.length }, "Compared finished stock counts with till stock figures. Counts were not approved and the till was not changed.");
  }

  function fn11(data, parts) {
    var today = data.today || londonDay();
    var till = data.till_stock;
    var reports = data.reports;
    if (!till && !reports && !data.stockin) return unavailable("Daily stock figures are not available.");
    var rows = [];
    rows.push({ item: "Report date", value: today });
    if (till) {
      rows.push({ item: "Till stock snapshot", value: till.taken_display || till.taken_at || till.taken_at_iso || "present" });
      rows.push({ item: "Till readable", value: till.till_ok === false || till.till_offline ? "no" : "yes" });
      rows.push({ item: "Till barcodes", value: till.stock ? Object.keys(till.stock).length : 0 });
    } else rows.push({ item: "Till stock snapshot", value: "not available" });
    if (reports && reports.generated_at) rows.push({ item: "Home reports snapshot", value: reports.generated_at });
    if (parts.low) rows.push({ item: "Zero / negative / low stock lines", value: (parts.low.counts.zero || 0) + (parts.low.counts.negative || 0) + (parts.low.counts.low || 0) });
    if (parts.delivery) rows.push({ item: "Delivery vs invoice flags", value: parts.delivery.counts.flagged || 0 });
    if (parts.drafts) rows.push({ item: "Duplicate draft groups", value: parts.drafts.counts.duplicate_groups || 0 });
    if (parts.expiry) rows.push({ item: "Use-by flags", value: parts.expiry.counts.flagged || 0 });
    if (parts.sync) rows.push({ item: "Stock sync", value: parts.sync.counts.status || (parts.sync.available ? "checked" : "not available") });
    return ok(rows, { lines: rows.length }, "Daily stock report view from the latest snapshots already in the app. No scheduled routine was created and no email was sent.");
  }

  function fn12(data) {
    var sync = data.stockin_sync;
    var till = data.till_stock;
    var SI = data.stockin;
    var live = data.live_status;
    if (!sync && !till && !SI && !live) return unavailable("Stock sync status is not available.");
    var now = Date.now();
    var rows = [];
    var stuck = false;
    var status = "ok";
    if (sync) {
      var last = Date.parse(sync.last_synced_at || "") || 0;
      var runningLong = sync.status === "running" && last && (now - last) > 30 * 60 * 1000;
      var stale = last && (now - last) > SYNC_STALE_MS;
      if (sync.status === "error" || runningLong || stale) { stuck = true; status = "stuck"; }
      rows.push({ check: "Deliveries sync", status: sync.status || "", last: sync.last_synced_display || sync.last_synced_at || "", note: sync.note || sync.alert || "", stuck: sync.status === "error" || runningLong || stale });
    } else rows.push({ check: "Deliveries sync", status: "not available", last: "", note: "stockin_sync data is not available.", stuck: false });
    if (till) {
      var taken = Date.parse(till.taken_at_iso || till.last_ok_at_iso || "") || 0;
      var tillStuck = till.till_ok === false || till.till_offline || (taken && (now - taken) > SYNC_STALE_MS);
      if (tillStuck) { stuck = true; status = "stuck"; }
      rows.push({ check: "Till stock snapshot", status: tillStuck ? "stuck or offline" : "ok", last: till.taken_display || till.taken_at_iso || "", note: till.error || "", stuck: !!tillStuck });
    }
    if (SI && SI.generated_at) {
      var gen = Date.parse(SI.generated_at) || 0;
      var old = gen && (now - gen) > SYNC_STALE_MS;
      if (old) { stuck = true; status = "stuck"; }
      rows.push({ check: "Deliveries data refresh", status: old ? "old" : "ok", last: SI.generated_display || SI.generated_at, note: "", stuck: !!old });
    }
    if (live && live.sources && live.sources.till) {
      var t = live.sources.till;
      if (!t.live) { stuck = true; status = "stuck"; }
      rows.push({ check: "Till live read", status: t.live ? "live" : "not live", last: t.last_ok_display || "", note: t.note || "", stuck: !t.live });
    }
    return ok(rows, { stuck: stuck, status: status }, stuck ? "The stock sync looks stuck or the till snapshot is old. This page only reports it." : "The stock sync does not look stuck on the latest snapshots.");
  }

  function fn13(data) {
    var products = allProducts(data);
    if (!products.length) return unavailable("Product names, barcodes and last sale dates are not available.");
    var today = data.today || londonDay();
    var groups = {};
    var missingSale = 0;
    products.forEach(function (p) {
      var name = normName(p.name);
      if (!name) return;
      if (!groups[name]) groups[name] = [];
      var bcs = (p.barcodes && p.barcodes.length) ? p.barcodes : [""];
      bcs.forEach(function (bc) {
        groups[name].push({ name: p.name, barcode: bc, last_sale: parseDay(p.last_sale) || p.last_sale || "", stock: p.stock, id: p.id });
      });
      if (!p.last_sale) missingSale++;
    });
    if (missingSale === products.length) return unavailable("Last sale dates are not available, so unsold duplicate barcodes cannot be checked.");
    var rows = [];
    Object.keys(groups).forEach(function (name) {
      var items = groups[name];
      var barcodes = {};
      items.forEach(function (it) { if (it.barcode) barcodes[bkey(it.barcode) || it.barcode] = 1; });
      if (Object.keys(barcodes).length < 2) return;
      var unsold = items.filter(function (it) {
        if (!it.last_sale) return true;
        var age = daysBetween(today, it.last_sale);
        return age != null && age >= LONG_UNSOLD_DAYS;
      });
      if (!unsold.length) return;
      rows.push({
        name: items[0].name,
        barcodes: items.map(function (it) { return { barcode: it.barcode || "none", last_sale: it.last_sale || "no sale date", stock: it.stock }; })
      });
    });
    return ok(rows, { groups: rows.length }, "Same product name, different barcodes, and at least one barcode has not sold for " + LONG_UNSOLD_DAYS + " days or has no sale date. Products were not merged, renamed or deleted.");
  }

  function runAll(data) {
    data = data || {};
    var parts = {};
    parts.delivery = fn1(data);
    parts.finished = fn2(data);
    parts.drafts = fn3(data);
    parts.totals = fn4(data);
    parts.low = fn5(data);
    parts.orders = fn6(data);
    parts.wholesale = fn7(data);
    parts.margins = fn8(data);
    parts.expiry = fn9(data);
    parts.counts = fn10(data);
    parts.sync = fn12(data);
    parts.dupes = fn13(data);
    parts.daily = fn11(data, parts);
    return parts;
  }

  return {
    runAll: runAll,
    fn1: fn1, fn2: fn2, fn3: fn3, fn4: fn4, fn5: fn5, fn6: fn6, fn7: fn7,
    fn8: fn8, fn9: fn9, fn10: fn10, fn11: fn11, fn12: fn12, fn13: fn13,
    productsFromStockin: productsFromStockin,
    money: money, londonDay: londonDay, LONG_UNSOLD_DAYS: LONG_UNSOLD_DAYS
  };
});
