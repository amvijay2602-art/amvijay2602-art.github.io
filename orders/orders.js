/* Birkhill Orders list helpers. ES5.
   The phone reads orders/orders.json (encrypted on the live site).
   Nothing here sends an order or changes the till.

   JSON format (version 1), file orders/orders.json:
   {
     "version": 1,
     "sample": false,
     "generated_at": "2026-12-05T14:25:00+00:00",
     "generated_display": "5 Dec 2026, 2:25pm",
     "list_date": "2026-12-05",
     "title": "Order list 5 Dec 2026",
     "shop": "Birkhill Stores",
     "note": "Nothing has been ordered. The till has not been changed.",
     "suppliers": [
       { "id": "parfetts", "name": "Parfetts" },
       { "id": "dhamecha", "name": "Dhamecha" },
       { "id": "booker", "name": "Booker" },
       { "id": "unique", "name": "Unique Dairies" },
       { "id": "eden", "name": "Eden Farm", "min_ex_vat": 200 },
       { "id": "country", "name": "Country Choice" },
       { "id": "tns", "name": "TNS" },
       { "id": "none", "name": "No supplier price yet" }
     ],
     "lines": [
       {
         "id": "line-1",
         "name": "Product name from the till",
         "barcode": "5000111000001",
         "dept": "SOFT DRINKS",
         "kind": "promo",
         "supplier": "dhamecha",
         "usual_supplier": "dhamecha",
         "qty": 2,
         "unit": "case",
         "pack": 24,
         "stock": 4,
         "sold_per_day": 1.5,
         "days_left": 2.7,
         "parfetts_case_ex_vat": 8.4,
         "dhamecha_case_ex_vat": 7.9,
         "case_cost_ex_vat": 7.9
       }
     ],
     "problems": [
       { "id": "prob-1", "name": "Product", "barcode": "5000", "dept": "GROCERY FOOD", "stock": -2,
         "reason": "Till stock is below zero, so this line is not ordered.", "ordered": false }
     ],
     "tobacco": [
       { "id": "tob-1", "name": "Lost Mary", "dept": "TOBACCO", "note": "Info only. Not ordered.", "ordered": false }
     ],
     "catalog": [
       { "id": "cat-1", "name": "Another product", "barcode": "5000", "dept": "GROCERY FOOD",
         "parfetts_case_ex_vat": null, "dhamecha_case_ex_vat": 4.5, "usual_supplier": "dhamecha" }
     ]
   }

   dept is the Parfetts department (SOFT DRINKS, CONFECTIONERY, CRISPS SNACKS & NUTS, GROCERY FOOD,
   BEER LAGER, WINE, FROZEN, CHILLED, PRODUCE, BAKERY, OTHER / TO CHECK, and any other name in the file).
   parfetts_case_ex_vat and dhamecha_case_ex_vat are ex-VAT case prices, or null when unknown.
   days_left is stock divided by sold_per_day. Under 3 days is red. 3 to 7 days is amber.
   usual_supplier is who the line is usually ordered from.
   problems and tobacco are never ordered. ordered must be false. Tobacco is info only.
*/
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BirkhillOrders = api;
})(typeof window !== "undefined" ? window : this, function () {
  var KINDS = { promo: "Promo", standard: "Standard", chilled: "Chilled and bakery" };
  var DEPTS = ["SOFT DRINKS", "CONFECTIONERY", "CRISPS SNACKS & NUTS", "GROCERY FOOD", "GROCERY NON FOOD", "BEER LAGER", "WINE", "SPIRITS", "FROZEN", "CHILLED", "PRODUCE", "BAKERY", "OTHER / TO CHECK"];
  var SUPPLIER_PICKS = [
    { id: "all", name: "All" },
    { id: "parfetts", name: "Parfetts" },
    { id: "dhamecha", name: "Dhamecha" },
    { id: "booker", name: "Booker" },
    { id: "unique", name: "Unique Dairies" },
    { id: "eden", name: "Eden Farm" },
    { id: "country", name: "Country Choice" },
    { id: "tns", name: "TNS" }
  ];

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
  function headDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(String(iso))) return "";
    var days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    var p = String(iso).slice(0, 10).split("-");
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    return days[d.getUTCDay()] + " " + ukDate(iso);
  }
  function unitsPerCase(line) {
    var label = String((line && (line.pack_label || line.pack)) || "");
    var nums = label.match(/\d+/g);
    var size = /ml|ltr|litre|\d\s*l\b|g\b|kg/i.test(label);
    if (nums && nums.length >= 3 && size) return (+nums[0]) * (+nums[1]) || 1;
    if (nums && nums.length >= 2 && size && +nums[nums.length - 1] >= 20) return +nums[0] || 1;
    if (nums && nums.length && !size) {
      var p = 1;
      for (var i = 0; i < nums.length; i++) p *= +nums[i];
      return p || 1;
    }
    if (nums && nums.length) return +nums[0] || 1;
    var n = finite(line && line.pack);
    return n != null && n > 0 ? n : 1;
  }
  function suggestedCases(line, coverDays) {
    var cover = finite(coverDays);
    if (cover == null || cover < 0) cover = 10;
    var spd = finite(line && line.sold_per_day);
    var stock = finite(line && line.stock);
    if (spd == null || spd <= 0) {
      var fallback = finite(line && line.qty);
      return fallback == null ? 0 : fallback;
    }
    if (stock == null) stock = 0;
    var units = spd * cover - stock;
    if (units <= 0) return 0;
    var per = unitsPerCase(line);
    if (!(per > 0)) per = 1;
    return Math.ceil(units / per - 1e-9);
  }
  function supplierName(data, id) {
    if (id === "all") return "All";
    var picks = SUPPLIER_PICKS.concat((data && data.suppliers) || []);
    for (var i = 0; i < picks.length; i++) if (picks[i].id === id) return picks[i].name || id;
    if (id === "none") return "No supplier price yet";
    return id || "Supplier";
  }
  function kindLabel(kind) { return KINDS[kind] || kind || ""; }
  function cheaperSide(line) {
    var p = finite(line && line.parfetts_case_ex_vat);
    var d = finite(line && line.dhamecha_case_ex_vat);
    if (p == null && d == null) return "";
    if (p == null) return "dhamecha";
    if (d == null) return "parfetts";
    if (p < d) return "parfetts";
    if (d < p) return "dhamecha";
    return "same";
  }
  function hasSupplierPrice(line, supplierId) {
    if (!supplierId || supplierId === "all") return true;
    if (supplierId === "parfetts") return finite(line.parfetts_case_ex_vat) != null;
    if (supplierId === "dhamecha") return finite(line.dhamecha_case_ex_vat) != null;
    return (line.usual_supplier || line.supplier || "") === supplierId;
  }
  function casePrice(line, supplierId) {
    if (supplierId === "parfetts") return finite(line.parfetts_case_ex_vat);
    if (supplierId === "dhamecha") return finite(line.dhamecha_case_ex_vat);
    if (supplierId && supplierId !== "all") {
      if ((line.usual_supplier || line.supplier) === supplierId) return finite(line.case_cost_ex_vat);
      return null;
    }
    var u = line.usual_supplier || line.supplier;
    if (u === "parfetts" && finite(line.parfetts_case_ex_vat) != null) return finite(line.parfetts_case_ex_vat);
    if (u === "dhamecha" && finite(line.dhamecha_case_ex_vat) != null) return finite(line.dhamecha_case_ex_vat);
    var side = cheaperSide(line);
    if (side === "parfetts" || side === "same") return finite(line.parfetts_case_ex_vat);
    if (side === "dhamecha") return finite(line.dhamecha_case_ex_vat);
    return finite(line.case_cost_ex_vat);
  }
  function lineCost(line, qty, supplierId) {
    if (!line) return null;
    var q = qty == null ? finite(line.qty) : finite(qty);
    if (q == null) return null;
    var c = casePrice(line, supplierId || "all");
    if (c == null) return null;
    return round2(c * q);
  }
  function daysLeft(line) {
    if (!line) return null;
    var given = finite(line.days_left);
    if (given != null) return given;
    var spd = finite(line.sold_per_day);
    var stock = finite(line.stock);
    if (spd == null || spd <= 0 || stock == null) return null;
    return Math.round((stock / spd) * 10) / 10;
  }
  function daysTone(n) {
    if (n == null || !isFinite(n)) return "";
    if (n < 3) return "red";
    if (n <= 7) return "amber";
    return "";
  }
  function markOf(marks, id) {
    var m = marks && marks[id];
    if (!m) return { state: "open", qty: null };
    var state = m.state === "basket" || m.state === "skip" ? m.state : "open";
    return { state: state, qty: finite(m.qty) };
  }
  function effQty(line, marks, cover) {
    var m = markOf(marks, line.id);
    if (m.qty != null) return m.qty;
    if (cover != null && cover !== "") return suggestedCases(line, cover);
    var q = finite(line.qty);
    return q == null ? 0 : q;
  }
  function matchesQuery(item, query) {
    if (!query) return true;
    var q = String(query).toLowerCase().replace(/\s+/g, " ").trim();
    if (!q) return true;
    var hay = [item.name, item.barcode, item.dept, item.note, item.reason].join(" ").toLowerCase();
    return hay.indexOf(q) >= 0;
  }
  function deptTitle(dept) {
    if (!dept || dept === "all") return "All";
    return String(dept).toLowerCase().replace(/(^|[^a-z0-9])([a-z])/g, function (_, a, b) { return a + b.toUpperCase(); });
  }
  function deptOptions(data) {
    var present = {};
    ((data && data.lines) || []).forEach(function (line) { present[line.dept || "OTHER / TO CHECK"] = 1; });
    var order = DEPTS.slice();
    Object.keys(present).forEach(function (d) {
      if (order.indexOf(d) < 0) order.splice(Math.max(0, order.length - 1), 0, d);
    });
    var out = [{ id: "all", name: "All" }];
    order.forEach(function (d) { if (present[d]) out.push({ id: d, name: deptTitle(d) }); });
    return out;
  }
  function totalCaption(supplierId, dept, data) {
    var s = supplierName(data, supplierId || "all");
    if (!dept || dept === "all") return "TOTAL (" + s + ")";
    return "TOTAL (" + s + " \u00b7 " + deptTitle(dept) + ")";
  }
  function visibleLines(data, marks, tab, supplierId, kind, query, dept) {
    return ((data && data.lines) || []).filter(function (line) {
      if (!hasSupplierPrice(line, supplierId)) return false;
      if (dept && dept !== "all" && (line.dept || "OTHER / TO CHECK") !== dept) return false;
      if (kind && kind !== "all" && line.kind !== kind) return false;
      var state = markOf(marks, line.id).state;
      if (tab === "basket" && state !== "basket") return false;
      if (tab === "skip" && state !== "skip") return false;
      if (tab === "open" && state === "skip") return false;
      return matchesQuery(line, query);
    });
  }
  function groupByDept(lines) {
    var buckets = {};
    (lines || []).forEach(function (line) {
      var d = line.dept || "OTHER / TO CHECK";
      if (!buckets[d]) buckets[d] = [];
      buckets[d].push(line);
    });
    var order = DEPTS.slice();
    Object.keys(buckets).forEach(function (d) {
      if (order.indexOf(d) < 0) order.splice(Math.max(0, order.length - 1), 0, d);
    });
    var out = [];
    order.forEach(function (d) {
      if (buckets[d] && buckets[d].length) out.push({ dept: d, lines: buckets[d] });
    });
    return out;
  }
  function deptMoney(lines, marks, supplierId, cover) {
    var ex = 0, unknown = 0, n = 0;
    (lines || []).forEach(function (line) {
      n += 1;
      var cost = lineCost(line, effQty(line, marks, cover), supplierId);
      if (cost == null) unknown += 1;
      else ex = round2(ex + cost);
    });
    return { lines: n, ex: ex, unknown: unknown };
  }
  function summarise(data, marks, supplierId, cover) {
    var lines = visibleLines(data, marks || {}, "open", supplierId || "all", "all", "");
    var basketN = 0, skipN = 0;
    ((data && data.lines) || []).forEach(function (line) {
      if (!hasSupplierPrice(line, supplierId)) return;
      var st = markOf(marks, line.id).state;
      if (st === "basket") basketN += 1;
      else if (st === "skip") skipN += 1;
    });
    var moneyBag = deptMoney(lines, marks, supplierId || "all", cover);
    return {
      lines: lines.length,
      basket: basketN,
      skipped: skipN,
      ex: moneyBag.ex,
      unknown: moneyBag.unknown,
      problems: ((data && data.problems) || []).length,
      tobacco: ((data && data.tobacco) || []).length
    };
  }
  function shareText(data, lines, supplierId, marks, cover) {
    var name = supplierName(data, supplierId);
    var groups = groupByDept(lines);
    var parts = ["Birkhill order" + (data && data.sample ? " (test)" : "") + " — " + name, headDate(data && data.list_date) || "", "Target cover: " + (cover == null ? 10 : cover) + " days", "Nothing has been sent. The till is not changed.", ""];
    var total = 0, unknown = 0;
    groups.forEach(function (g) {
      parts.push(g.dept);
      g.lines.forEach(function (line) {
        var q = effQty(line, marks, cover);
        var cost = lineCost(line, q, supplierId);
        if (cost == null) unknown += 1;
        else total = round2(total + cost);
        parts.push("- " + line.name + " x" + q + (cost == null ? "" : "  " + money(cost) + " ex VAT"));
      });
      parts.push("");
    });
    parts.push("Known total " + money(total) + " ex VAT" + (unknown ? " (" + unknown + " with no price)" : ""));
    return parts.join("\n");
  }
  function supplierOptions(data) {
    var seen = {};
    var out = [];
    SUPPLIER_PICKS.forEach(function (s) { seen[s.id] = 1; out.push(s); });
    ((data && data.suppliers) || []).forEach(function (s) {
      if (!s || !s.id || s.id === "none" || seen[s.id]) return;
      seen[s.id] = 1;
      out.push(s);
    });
    ((data && data.lines) || []).forEach(function (line) {
      var id = line.usual_supplier;
      if (!id || seen[id] || id === "none") return;
      seen[id] = 1;
      out.push({ id: id, name: supplierName(data, id) });
    });
    return out;
  }
  function validate(data) {
    var errs = [];
    if (!data || typeof data !== "object") return ["The order file is not a JSON object."];
    if (data.version !== 1) errs.push("version must be 1.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(data.list_date || ""))) errs.push("list_date must be YYYY-MM-DD.");
    if (!Array.isArray(data.lines)) errs.push("lines must be a list.");
    var ids = {};
    (data.suppliers || []).forEach(function (s) { if (s && s.id) ids[s.id] = 1; });
    var seen = {};
    (data.lines || []).forEach(function (line, i) {
      var where = "Line " + (i + 1);
      if (!line || !line.id) { errs.push(where + " needs an id."); return; }
      if (seen[line.id]) errs.push(where + " repeats id " + line.id + ".");
      seen[line.id] = 1;
      if (!line.name) errs.push(where + " needs a name.");
      if (!line.dept) errs.push(where + " needs a dept.");
      if (!KINDS[line.kind]) errs.push(where + " kind must be promo, standard or chilled.");
      if (!line.usual_supplier) errs.push(where + " needs usual_supplier.");
      var q = finite(line.qty);
      if (q == null || q < 0) errs.push(where + " qty must be a number, 0 or more.");
      ["parfetts_case_ex_vat", "dhamecha_case_ex_vat"].forEach(function (k) {
        if (line[k] != null && line[k] !== "" && finite(line[k]) == null) errs.push(where + " " + k + " must be a number or null.");
      });
    });
    (data.problems || []).forEach(function (p, i) {
      if (!p || p.ordered !== false) errs.push("Problem " + (i + 1) + " must say ordered: false.");
    });
    (data.tobacco || []).forEach(function (p, i) {
      if (!p || p.ordered !== false) errs.push("Tobacco line " + (i + 1) + " must say ordered: false.");
    });
    return errs;
  }

  return {
    KINDS: KINDS,
    DEPTS: DEPTS,
    finite: finite,
    round2: round2,
    money: money,
    ukDate: ukDate,
    headDate: headDate,
    unitsPerCase: unitsPerCase,
    suggestedCases: suggestedCases,
    supplierName: supplierName,
    kindLabel: kindLabel,
    cheaperSide: cheaperSide,
    hasSupplierPrice: hasSupplierPrice,
    casePrice: casePrice,
    lineCost: lineCost,
    daysLeft: daysLeft,
    daysTone: daysTone,
    markOf: markOf,
    effQty: effQty,
    matchesQuery: matchesQuery,
    visibleLines: visibleLines,
    groupByDept: groupByDept,
    deptMoney: deptMoney,
    summarise: summarise,
    shareText: shareText,
    supplierOptions: supplierOptions,
    deptTitle: deptTitle,
    deptOptions: deptOptions,
    totalCaption: totalCaption,
    validate: validate
  };
});
