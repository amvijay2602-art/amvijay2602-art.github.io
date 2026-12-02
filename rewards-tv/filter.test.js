/* Checks the shop TV keeps only the offers staff ticked, and shows every current offer otherwise. */
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const path = require("node:path");

const tv = path.join(__dirname, "tv.js");

function render(data) {
  const proc = spawnSync(process.execPath, [tv, "--render"], {
    input: JSON.stringify(data),
    encoding: "utf8",
  });
  assert.equal(proc.status, 0, proc.stderr);
  return JSON.parse(proc.stdout);
}

const feed = {
  updated: "2 December 2026, 2:00pm",
  updated_iso: "2026-12-02T14:00:00+00:00",
  promotions: [
    { id: "till-1", title: "Tea", headline: "Tea", deal: "Now £1.00", department: "Grocery", start_iso: "2026-01-01T00:00:00+00:00", end_iso: "2026-12-31T23:59:59+00:00" },
    { id: "till-2", title: "Milk", headline: "Milk", deal: "2 for £2.00", department: "Chilled and frozen", start_iso: "2026-01-01T00:00:00+00:00", end_iso: "2026-12-31T23:59:59+00:00" },
    { id: "till-old", title: "Ended", headline: "Ended", deal: "Now £0.50", department: "Grocery", start_iso: "2020-01-01T00:00:00+00:00", end_iso: "2020-01-02T00:00:00+00:00" },
  ],
};

test("no choice shows every current offer", () => {
  const built = render(feed);
  assert.match(built.status, /2 offers/);
  assert.match(built.html, /Tea/);
  assert.match(built.html, /Milk/);
  assert.doesNotMatch(built.html, /Ended/);
  assert.equal(built.ids, "till-1,till-2");
});

test("an empty tick list shows every current offer", () => {
  const built = render(Object.assign({}, feed, { tv_picks: { mode: "chosen", ids: [] } }));
  assert.equal(built.ids, "till-1,till-2");
});

test("show all shows every current offer", () => {
  const built = render(Object.assign({}, feed, { tv_picks: { mode: "all", ids: [] } }));
  assert.equal(built.ids, "till-1,till-2");
});

test("a tick list shows only those offers that are still current", () => {
  const built = render(Object.assign({}, feed, { tv_picks: { mode: "chosen", ids: ["till-2", "till-old", "nope"] } }));
  assert.equal(built.ids, "till-2");
  assert.match(built.html, /Milk/);
  assert.doesNotMatch(built.html, /Tea/);
  assert.match(built.status, /1 offer chosen for the TV/);
});

test("ticks for offers that have ended do not fall back to the full list", () => {
  const built = render(Object.assign({}, feed, { tv_picks: { mode: "chosen", ids: ["till-old"] } }));
  assert.equal(built.ids, "");
  assert.match(built.html, /not on sale just now/);
});
