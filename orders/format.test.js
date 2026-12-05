/* Checks the 5 Dec sample and the department, price and days-left rules. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const Orders = require("./orders.js");

const sample = JSON.parse(fs.readFileSync(path.join(__dirname, "sample-orders.json"), "utf8"));

function byName(name) {
  return sample.lines.filter((l) => l.name === name)[0];
}

test("the sample file matches version 1", () => {
  assert.deepEqual(Orders.validate(sample), []);
  assert.equal(sample.sample, true);
  assert.ok(sample.lines.length >= 28);
  assert.ok(sample.lines.length <= 45);
  assert.ok(sample.problems.length >= 2);
  assert.ok(sample.tobacco.length >= 1);
});

test("lines are grouped by Parfetts department, soft drinks first", () => {
  const groups = Orders.groupByDept(sample.lines);
  assert.equal(groups[0].dept, "SOFT DRINKS");
  assert.ok(groups.some((g) => g.dept === "BEER LAGER"));
  assert.ok(groups.some((g) => g.dept === "CRISPS SNACKS & NUTS"));
  assert.ok(groups.some((g) => g.dept === "CONFECTIONERY"));
  assert.equal(groups[groups.length - 1].dept === "OTHER / TO CHECK" || groups.some((g) => g.dept === "OTHER / TO CHECK"), true);
});

test("the cheaper case price is ticked and the line cost uses it", () => {
  const beer = byName("1664 Biere PMP");
  assert.equal(Orders.cheaperSide(beer), "dhamecha");
  assert.equal(Orders.lineCost(beer, 10, "all"), 239.9);
  assert.equal(Orders.lineCost(beer, 10, "parfetts"), 266.5);
  assert.equal(Orders.daysLeft(beer), 3.8);
  assert.equal(Orders.daysTone(3.8), "amber");
  assert.equal(Orders.daysTone(0), "red");
  assert.equal(Orders.daysTone(8), "");
  const mins = byName("Maryland Minis");
  assert.equal(Orders.daysTone(Orders.daysLeft(mins)), "red");
});

test("the Parfetts filter drops lines with no Parfetts price and changes the total", () => {
  const all = Orders.summarise(sample, {}, "all");
  const par = Orders.summarise(sample, {}, "parfetts");
  const dha = Orders.summarise(sample, {}, "dhamecha");
  assert.ok(par.lines < all.lines);
  assert.ok(par.lines > 0);
  assert.equal(dha.lines, all.lines);
  assert.notEqual(par.ex, all.ex);
  const parLines = Orders.visibleLines(sample, {}, "open", "parfetts", "all", "");
  parLines.forEach((l) => assert.ok(l.parfetts_case_ex_vat != null));
  const beer = Orders.deptMoney(parLines.filter((l) => l.dept === "BEER LAGER"), {}, "parfetts");
  assert.ok(beer.lines >= 1);
  assert.ok(beer.ex > 0);
});

test("stock problems and tobacco stay off the order", () => {
  sample.problems.forEach((p) => {
    assert.equal(p.ordered, false);
    assert.equal(sample.lines.some((l) => l.barcode && l.barcode === p.barcode), false);
  });
  sample.tobacco.forEach((p) => assert.equal(p.ordered, false));
  assert.equal(sample.lines.some((l) => /lost mary|tobacco|vape/i.test(l.name)), false);
});

test("target cover turns sold-per-day and stock into cases", () => {
  assert.equal(Orders.suggestedCases({ sold_per_day: 2, stock: 4, pack_label: "6x2ltr", qty: 99 }, 10), 3);
  assert.equal(Orders.suggestedCases({ sold_per_day: 3, stock: 10, pack_label: "12x500ml", qty: 1 }, 10), 2);
  assert.equal(Orders.suggestedCases({ sold_per_day: 9, stock: 18, pack_label: "24x500ml", qty: 1 }, 10), 3);
  assert.equal(Orders.unitsPerCase({ pack_label: "6x4x568ml" }), 24);
  assert.equal(Orders.suggestedCases({ sold_per_day: 2, stock: 4, pack_label: "6x2ltr" }, 14), 4);
  assert.equal(Orders.headDate("2026-12-05"), "Sat 5 Dec 2026");
  const beer = byName("1664 Biere PMP");
  const at10 = Orders.suggestedCases(beer, 10);
  const at14 = Orders.suggestedCases(beer, 14);
  assert.ok(at14 >= at10);
  assert.equal(Orders.effQty(beer, {}, 10), at10);
  assert.equal(Orders.effQty(beer, { [beer.id]: { state: "open", qty: 1 } }, 14), 1);
});

test("a department filter combines with the supplier and names the total", () => {
  const lines = Orders.visibleLines(sample, {}, "open", "parfetts", "all", "", "SOFT DRINKS");
  assert.ok(lines.length > 0);
  lines.forEach((l) => {
    assert.equal(l.dept, "SOFT DRINKS");
    assert.ok(l.parfetts_case_ex_vat != null);
  });
  const opts = Orders.deptOptions(sample);
  assert.equal(opts[0].id, "all");
  assert.ok(opts.some((o) => o.id === "SOFT DRINKS" && o.name === "Soft Drinks"));
  assert.equal(opts.some((o) => o.id === "FROZEN"), false);
  assert.equal(Orders.totalCaption("parfetts", "SOFT DRINKS", sample), "TOTAL (Parfetts · Soft Drinks)");
  assert.equal(Orders.totalCaption("parfetts", "all", sample), "TOTAL (Parfetts)");
});

test("a supplier share list names the supplier and the lines", () => {
  const lines = Orders.visibleLines(sample, {}, "open", "parfetts", "all", "");
  const text = Orders.shareText(sample, lines, "parfetts", {});
  assert.match(text, /Parfetts/);
  assert.match(text, /Nothing has been sent/);
  assert.match(text, /1664 Biere PMP/);
});
