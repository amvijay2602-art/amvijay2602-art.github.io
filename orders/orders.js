/* Birkhill Orders list helpers. ES5. The phone reads orders/orders.json (encrypted on the live site).
   Nothing here sends an order or changes the till.

   JSON format (version 1), file orders/orders.json:
   {
     "version": 1,
     "sample": false,
     "generated_at": "2026-12-05T09:00:00+00:00",
     "generated_display": "5 Dec 2026, 9:00am",
     "list_date": "2026-12-05",
     "title": "Order list 5 Dec 2026",
     "shop": "Birkhill Stores",
     "note": "Nothing has been ordered. The till has not been changed.",
     "excluded": ["tobacco", "vapes", "nicotine"],
     "cover": { "promo_days": 60, "standard_days": 7, "chilled_days": 7 },
     "suppliers": [
       { "id": "parfetts", "name": "Parfetts" },
       { "id": "eden", "name": "Eden Farm", "min_ex_vat": 200 },
       { "id": "none", "name": "No supplier price yet" }
     ],
     "lines": [
       {
         "id": "line-1",
         "name": "Product name from the till",
         "barcode": "5000111000001",
         "dept": "Soft drinks",
         "kind": "promo",
         "supplier": "parfetts",
         "qty": 2,
         "unit": "case",
         "pack": 24,
         "stock": 4,
         "sold_days": 14,
         "sold": 20,
         "cover_days": 60,
         "case_cost_ex_vat": 8.4,
         "promo_ends": "2026-12-31",
         "use_by": "",
         "note": ""
       }
     ],
     "problems": [
       {
         "id": "prob-1",
         "name": "Product name",
         "barcode": "5000111000093",
         "dept": "Grocery",
         "stock": -2,
         "reason": "Till stock is below zero, so this line is not ordered.",
         "ordered": false
       }
     ]
   }

   kind is "promo", "standard", or "chilled" (chilled includes bakery).
   supplier is a suppliers[].id. Use "none" when no wholesale price is known.
   qty is the suggested number of cases (or singles when unit is "each").
   case_cost_ex_vat is the ex-VAT price of one case. Leave it null when unknown.
   line_ex_vat, when set, is the ex-VAT cost of the suggested quantity and is used instead of case_cost_ex_vat times qty.
   problems are listed and never ordered. ordered must be false.
   Tobacco, vapes and nicotine stay out of lines and problems.
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BirkhillOrders = api;
})(typeof window !== "undefined" ? window : this, function () {
  var KINDS = { promo: "Promo", standard: "Standard", chilled: "Chilled and bakery" };
  var KIND_ORDER = { promo: 0, standard: 1, chilled: 2 };

  function finite(v) {
    var n = typeof v === "number" ? v : (v === "" || v == null ? NaN : Number(v));
    return typeof n === "number" && isFinite(n) ? n : null;
  }
  function round2(n) { return Math.round(n * 100) / 100; }
  function money(n) {
    var v = finite(n);
    if (v == null) return "";
    return "\u00a3" + v.toFixed(2);
  }
  function ukDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(String(iso))) return "";
    var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    var p = String(iso).slice(0, 10).split("-");
    return String(+p[2]) + " " + months[+p[1] - 1] + " " + p[0];
  }
  function supplierName(data, id) {
    var list = (data && data.suppliers) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].name || id;
    if (id === "none") return "No supplier price yet";
    return id || "Supplier";
  }
  function supplierMin(data, id) {
    var list = (data && data.suppliers) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return finite(list[i].min_ex_vat);
    return null;
  }
  function kindLabel(kind) { return KINDS[kind] || kind || ""; }

  function lineCost(line, qty) {
    if (!line) return null;
    var q = qty == null ? finite(line.qty) : finite(qty);
    if (q == null) return null;
    var suggested = finite(line.qty);
    if (line.line_ex_vat != null && line.line_ex_vat !== "" && suggested != null && suggested > 0) {
      var given = finite(line.line_ex_vat);
      if (given != null) return round2(given * (q / suggested));
    }
    var c = finite(line.case_cost_ex_vat);
    if (c == null) return null;
    return round2(c * q);
  }

  function markOf(marks, id) {
    var m = marks && marks[id];
    if (!m) return { state: "open", qty: null };
    var state = m.state === "basket" || m.state === "skip" ? m.state : "open";
    return { state: state, qty: finite(m.qty) };
  }
  function effQty(line, marks) {
    var m = markOf(marks, line.id);
    return m.qty == null ? finite(line.qty) : m.qty;
  }

  function blankBag() { return { lines: 0, ex: 0, unknown: 0, bySupplier: {} }; }
  function addBag(bag, supplier, cost) {
    if (!bag.bySupplier[supplier]) bag.bySupplier[supplier] = { lines: 0, ex: 0, unknown: 0 };
    var row = bag.bySupplier[supplier];
    bag.lines += 1;
    row.lines += 1;
    if (cost == null) { bag.unknown += 1; row.unknown += 1; }
    else { bag.ex = round2(bag.ex + cost); row.ex = round2(row.ex + cost); }
  }

  function summarise(data, marks) {
    var lines = (data && data.lines) || [];
    var byKind = { promo: 0, standard: 0, chilled: 0 };
    var suggested = blankBag(), basket = blankBag(), skipped = 0, open = 0;
    lines.forEach(function (line) {
      if (byKind[line.kind] != null) byKind[line.kind] += 1;
      var qty = effQty(line, marks);
      var cost = lineCost(line, qty);
      var state = markOf(marks, line.id).state;
      addBag(suggested, line.supplier || "none", lineCost(line, finite(line.qty)));
      if (state === "basket") addBag(basket, line.supplier || "none", cost);
      else if (state === "skip") skipped += 1;
      else open += 1;
    });
    var edenMin = supplierMin(data, "eden");
    var edenSuggested = suggested.bySupplier.eden ? suggested.bySupplier.eden.ex : 0;
    var edenBasket = basket.bySupplier.eden ? basket.bySupplier.eden.ex : 0;
    return {
      lines: lines.length,
      byKind: byKind,
      problems: ((data && data.problems) || []).length,
      open: open,
      skipped: skipped,
      suggested: suggested,
      basket: basket,
      eden: edenMin == null ? null : {
        min: edenMin,
        suggested: edenSuggested,
        basket: edenBasket,
        shortSuggested: round2(Math.max(0, edenMin - edenSuggested)),
        shortBasket: round2(Math.max(0, edenMin - edenBasket))
      }
    };
  }

  function groupLines(lines, suppliers) {
    var order = (suppliers || []).map(function (s) { return s.id; });
    var buckets = {};
    (lines || []).forEach(function (line) {
      var k = line.supplier || "none";
      if (!buckets[k]) buckets[k] = [];
      buckets[k].push(line);
    });
    return Object.keys(buckets).sort(function (a, b) {
      var ia = order.indexOf(a), ib = order.indexOf(b);
      if (ia < 0) ia = 999;
      if (ib < 0) ib = 999;
      if (ia !== ib) return ia - ib;
      return a < b ? -1 : 1;
    }).map(function (k) {
      var rows = buckets[k].slice().sort(function (a, b) {
        var ka = KIND_ORDER[a.kind] == null ? 9 : KIND_ORDER[a.kind];
        var kb = KIND_ORDER[b.kind] == null ? 9 : KIND_ORDER[b.kind];
        if (ka !== kb) return ka - kb;
        return String(a.name || "").toLowerCase() < String(b.name || "").toLowerCase() ? -1 : 1;
      });
      return { id: k, lines: rows };
    });
  }

  function matchesQuery(item, query) {
    if (!query) return true;
    var q = String(query).toLowerCase().replace(/\s+/g, " ").trim();
    if (!q) return true;
    var hay = [item.name, item.barcode, item.dept, item.note, item.reason].join(" ").toLowerCase();
    return hay.indexOf(q) >= 0;
  }

  function visibleLines(data, marks, filter, query) {
    return ((data && data.lines) || []).filter(function (line) {
      var state = markOf(marks, line.id).state;
      if (filter === "basket" && state !== "basket") return false;
      if (filter === "skip" && state !== "skip") return false;
      if (filter === "open" && state !== "open") return false;
      if (filter.indexOf("kind:") === 0 && line.kind !== filter.slice(5)) return false;
      if (filter.indexOf("supplier:") === 0 && (line.supplier || "none") !== filter.slice(9)) return false;
      return matchesQuery(line, query);
    });
  }

  function validate(data) {
    var errs = [];
    if (!data || typeof data !== "object") return ["The order file is not a JSON object."];
    if (data.version !== 1) errs.push("version must be 1.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(data.list_date || ""))) errs.push("list_date must be YYYY-MM-DD.");
    if (!data.generated_at) errs.push("generated_at is required.");
    if (!Array.isArray(data.suppliers) || !data.suppliers.length) errs.push("suppliers must be a list.");
    var ids = {};
    (data.suppliers || []).forEach(function (s) {
      if (!s || !s.id || !s.name) errs.push("Each supplier needs an id and a name.");
      else ids[s.id] = 1;
    });
    if (!ids.none) errs.push('suppliers must include { "id": "none", "name": "No supplier price yet" }.');
    if (!Array.isArray(data.lines)) errs.push("lines must be a list.");
    var seen = {};
    (data.lines || []).forEach(function (line, i) {
      var where = "Line " + (i + 1);
      if (!line || !line.id) { errs.push(where + " needs an id."); return; }
      if (seen[line.id]) errs.push(where + " repeats id " + line.id + ".");
      seen[line.id] = 1;
      if (!line.name) errs.push(where + " needs a name.");
      if (!KINDS[line.kind]) errs.push(where + " kind must be promo, standard or chilled.");
      if (!line.supplier || !ids[line.supplier]) errs.push(where + " supplier must be one of the supplier ids.");
      var q = finite(line.qty);
      if (q == null || q < 0) errs.push(where + " qty must be a number, 0 or more.");
      if (line.case_cost_ex_vat != null && line.case_cost_ex_vat !== "" && finite(line.case_cost_ex_vat) == null) errs.push(where + " case_cost_ex_vat must be a number or null.");
    });
    (data.problems || []).forEach(function (p, i) {
      if (!p || !p.name) errs.push("Problem " + (i + 1) + " needs a name.");
      if (!p || p.ordered !== false) errs.push("Problem " + (i + 1) + " must say ordered: false. Problems are never ordered.");
    });
    return errs;
  }

  return {
    KINDS: KINDS,
    finite: finite,
    round2: round2,
    money: money,
    ukDate: ukDate,
    supplierName: supplierName,
    kindLabel: kindLabel,
    lineCost: lineCost,
    markOf: markOf,
    effQty: effQty,
    summarise: summarise,
    groupLines: groupLines,
    matchesQuery: matchesQuery,
    visibleLines: visibleLines,
    validate: validate
  };
});
