const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const R = require("./stock-runner.js");

const today = "2026-12-24";

describe("Stock Runner read-only checks", function () {
  it("flags missing, short and extra delivery lines", function () {
    const out = R.fn1({
      stockin: {
        docs: [{
          ref: "INV10001", sid: "SUP-001", status: "draft",
          lines: [
            { name: "Milk", bc: "1", exp: 4, rcv: 0, pid: 1 },
            { name: "Bread", bc: "2", exp: 6, rcv: 4, pid: 2 },
            { name: "Eggs", bc: "3", exp: 2, rcv: 3, pid: 3 }
          ]
        }]
      }
    });
    assert.equal(out.available, true);
    assert.equal(out.counts.missing, 1);
    assert.equal(out.counts.short, 1);
    assert.equal(out.counts.extra, 1);
  });

  it("reports a finished delivery job that never reached draft Stock In", function () {
    const out = R.fn2({
      stockin: {
        docs: [],
        till_drafts: [],
        deliveries: {
          history: [{ supplier: "Pound Wholesale", invoice_no: "PW1", job: { status: "finished", finished_by: "Kani" } }],
          ready: [], active: []
        }
      }
    });
    assert.equal(out.available, true);
    assert.equal(out.counts.missing_drafts, 1);
  });

  it("finds duplicate Stock In drafts", function () {
    const out = R.fn3({
      stockin: {
        docs: [
          { id: "A", ref: "30431672", status: "draft" },
          { id: "B", ref: "30431672", status: "draft" }
        ]
      }
    });
    assert.equal(out.counts.duplicate_groups, 1);
  });

  it("compares draft totals with invoice totals", function () {
    const out = R.fn4({
      stockin: {
        docs: [{
          id: "D1", ref: "30431672", status: "draft",
          scan: { totals: { goods: 10 } },
          lines: [{ pid: 1, rcv: 2, upc: 1, case_cost: 4 }]
        }]
      }
    });
    assert.equal(out.rows[0].draft_total_ex_vat, 8);
    assert.equal(out.rows[0].match, "does not match");
  });

  it("lists zero and low stock from till figures and sales", function () {
    const out = R.fn5({
      stockin_products: { p: [[1, "Cola", "330ml", ["111"], 0, 0.4, 1, 20, 24, 9.6], [2, "Water", "500ml", ["222"], 2, 0.2, 0.8, 20, 24, 4.8]] },
      supmap: { m: { "2": ["P", 0.2, 24, 14, 40] } }
    });
    assert.equal(out.counts.zero, 1);
    assert.equal(out.counts.low, 1);
  });

  it("suggests order quantities from recent sales", function () {
    const out = R.fn6({
      stockin_products: { p: [[1, "Cola", "330ml", ["111"], 1, 0.4, 1, 20, 24, 9.6]] },
      supmap: { m: { "1": ["P", 0.4, 24, 48, 100] } }
    });
    assert.equal(out.available, true);
    assert.ok(out.rows[0].suggested_qty >= 1);
  });

  it("compares wholesale prices when they exist", function () {
    const out = R.fn7({
      orders: { lines: [{ name: "Cola", barcode: "111", parfetts_case_ex_vat: 8.4, dhamecha_case_ex_vat: 7.9 }], catalog: [] },
      stockin: { docs: [{ sid: "SUP-006", lines: [{ name: "Cola", bc: "111", case_cost: 8.1 }] }], deliveries: { history: [{ supplier: "Pound Wholesale", lines: [{ name: "Cola", bc: "111", unit_price: 8.8 }] }] } }
    });
    assert.equal(out.available, true);
    assert.equal(out.rows[0].parfetts, 8.4);
    assert.equal(out.rows[0].booker, 8.1);
    assert.equal(out.rows[0].pound, 8.8);
  });

  it("flags margins under 25 percent", function () {
    const out = R.fn8({
      stockin_products: { p: [[1, "Cheap deal", "", ["111"], 3, 0.9, 1.0, 0]] }
    });
    assert.equal(out.counts.under_25, 1);
  });

  it("flags use-by dates close to expiry", function () {
    const out = R.fn9({
      today: today,
      datecheck: { records: [{ name: "Yogurt", bc: "9", batches: [{ d: "2026-12-25", q: 2, k: "useby" }] }] }
    });
    assert.equal(out.counts.flagged, 1);
  });

  it("compares finished counts with till stock", function () {
    const out = R.fn10({
      sessions: { finished: [{ dept: "Drinks", checked: [{ n: "Cola", b: "111", till: 5, cnt: 3 }] }] },
      till_stock: { stock: { "111": 5 } }
    });
    assert.equal(out.counts.differences, 1);
  });

  it("builds a daily stock report view without sending email", function () {
    const parts = { low: { counts: { zero: 1, negative: 0, low: 2 } }, delivery: { counts: { flagged: 3 } }, drafts: { counts: { duplicate_groups: 1 } }, expiry: { counts: { flagged: 4 } }, sync: { available: true, counts: { status: "ok" } } };
    const out = R.fn11({ today: today, till_stock: { stock: { a: 1 }, taken_display: "10:11", till_ok: true } }, parts);
    assert.equal(out.available, true);
    assert.match(out.note, /no email/i);
  });

  it("reports a stuck stock sync", function () {
    const out = R.fn12({
      stockin_sync: { status: "error", last_synced_at: "2026-12-24T06:00:00Z", note: "Till offline" }
    });
    assert.equal(out.counts.stuck, true);
  });

  it("finds same-name products with different barcodes and an old last sale", function () {
    const out = R.fn13({
      today: today,
      stockin_products: { p: [
        [1, "COLA 330ML", "", ["111"], 4, 0.4, 1, 20, 24, 9, "", "", "2026-12-20"],
        [2, "COLA 330ML", "", ["999"], 1, 0.4, 1, 20, 24, 9, "", "", "2026-01-01"]
      ] }
    });
    assert.equal(out.counts.groups, 1);
    assert.equal(out.rows[0].barcodes.length, 2);
  });

  it("marks a function unavailable instead of inventing figures", function () {
    const out = R.fn6({});
    assert.equal(out.available, false);
    assert.match(out.note, /not available/i);
    assert.equal(out.rows.length, 0);
  });
});
