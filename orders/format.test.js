/* Checks the sample order file and the cost, basket and problem rules. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const Orders = require("./orders.js");

const sample = JSON.parse(fs.readFileSync(path.join(__dirname, "sample-orders.json"), "utf8"));

test("the sample file matches version 1", () => {
  assert.deepEqual(Orders.validate(sample), []);
  assert.equal(sample.sample, true);
  assert.equal(sample.lines.length, 8);
  assert.equal(sample.problems.length, 2);
});

test("suggested costs match the sample prices", () => {
  const sum = Orders.summarise(sample, {});
  assert.equal(sum.byKind.promo, 2);
  assert.equal(sum.byKind.standard, 3);
  assert.equal(sum.byKind.chilled, 3);
  assert.equal(sum.suggested.bySupplier.parfetts.ex, 34.2);
  assert.equal(sum.suggested.bySupplier.dhamecha.ex, 18.6);
  assert.equal(sum.suggested.bySupplier.eden.ex, 34.15);
  assert.equal(sum.suggested.bySupplier.none.unknown, 1);
  assert.equal(sum.suggested.ex, 86.95);
  assert.equal(sum.eden.min, 200);
  assert.equal(sum.eden.shortSuggested, 165.85);
  assert.equal(sum.basket.lines, 0);
});

test("a basket tick uses the edited quantity and a skip leaves the cost out", () => {
  const marks = {
    "s-cola": { state: "basket", qty: 1 },
    "s-cheese": { state: "basket", qty: 2 },
    "s-rice": { state: "skip", qty: null }
  };
  const sum = Orders.summarise(sample, marks);
  assert.equal(sum.basket.lines, 2);
  assert.equal(sum.basket.bySupplier.parfetts.ex, 8.4);
  assert.equal(sum.basket.bySupplier.eden.ex, 22.8);
  assert.equal(sum.skipped, 1);
  assert.equal(sum.eden.shortBasket, 177.2);
  assert.equal(Orders.lineCost(sample.lines[0], 1), 8.4);
});

test("problems stay off the order lines", () => {
  sample.problems.forEach((p) => {
    assert.equal(p.ordered, false);
    assert.equal(sample.lines.some((l) => l.id === p.id), false);
  });
});

test("the to-order view hides lines already in the basket", () => {
  const marks = { "s-cola": { state: "basket", qty: 2 } };
  const open = Orders.visibleLines(sample, marks, "open", "");
  assert.equal(open.some((l) => l.id === "s-cola"), false);
  assert.equal(Orders.visibleLines(sample, marks, "basket", "cola").length, 1);
  assert.equal(Orders.visibleLines(sample, {}, "open", "5000111000008")[0].id, "s-rice");
});

test("supplier groups keep promo lines before standard lines", () => {
  const groups = Orders.groupLines(sample.lines, sample.suppliers);
  const parfetts = groups.filter((g) => g.id === "parfetts")[0];
  assert.deepEqual(parfetts.lines.map((l) => l.kind), ["promo", "standard", "standard"]);
  assert.equal(groups[groups.length - 1].id, "none");
});
