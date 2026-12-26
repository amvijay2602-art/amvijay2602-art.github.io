/* Shop TV: the till offer list stays the fallback, and Highlights posters draw as full cards in order. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const feed = {
  updated: "2 December 2026, 2:00pm",
  updated_iso: "2026-12-02T14:00:00+00:00",
  promotions: [
    { id: "till-1", title: "Tea", headline: "Tea", deal: "Now £1.00", department: "Grocery", start_iso: "2026-01-01T00:00:00+00:00", end_iso: "2026-12-31T23:59:59+00:00" },
    { id: "till-2", title: "Milk", headline: "Milk", deal: "2 for £2.00", department: "Chilled and frozen", start_iso: "2026-01-01T00:00:00+00:00", end_iso: "2026-12-31T23:59:59+00:00" },
    { id: "till-old", title: "Ended", headline: "Ended", deal: "Now £0.50", department: "Grocery", start_iso: "2020-01-01T00:00:00+00:00", end_iso: "2020-01-02T00:00:00+00:00" },
  ],
};

function loadTv() {
  const ctx = { process: { argv: ["node", "tv.js"] }, console };
  ctx.global = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "tv.js"), "utf8"), ctx);
  return ctx.BirkhillTv;
}

function render(data) {
  const { spawnSync } = require("node:child_process");
  const proc = spawnSync(process.execPath, [path.join(__dirname, "tv.js"), "--render"], {
    input: JSON.stringify(data),
    encoding: "utf8",
  });
  assert.equal(proc.status, 0, proc.stderr);
  return JSON.parse(proc.stdout);
}

test("the fallback list shows every current till offer", () => {
  const built = render(feed);
  assert.equal(built.ids, "till-1,till-2");
  assert.match(built.html, /Tea/);
  assert.match(built.html, /Milk/);
  assert.doesNotMatch(built.html, /Ended/);
});

test("a highlights poster card has the price, saving, end date and shop footer", () => {
  const tv = loadTv();
  const html = tv.posterCard({
    id: "a",
    title: "Magners 10PK 440ML",
    subtitle: "Pack size 440ML",
    promoPrice: "Now £10.00",
    savingText: "Save £2.50",
    normalText: "Normal price £12.50",
    expiryText: "Ends 6 December 2026",
    image: "https://amvijay2602-art.github.io/rewards/pimg/magners.jpg",
    kind: "offer",
  }, 0, true);
  assert.match(html, /Now £10\.00/);
  assert.match(html, /Save £2\.50/);
  assert.match(html, /Normal price £12\.50/);
  assert.match(html, /Ends 6 December 2026/);
  assert.match(html, /4-8 Fir Road, Eckington, Sheffield, S21 4BY/);
  assert.match(html, /Open 07:00-21:00\. 25 Dec 09:00-17:00\. 1 Jan 09:00-21:00/);
  assert.match(html, /\/rewards\/logo\.png/);
  assert.match(html, /class="tvposter-card"/);
  assert.match(html, /class="tvposter-img"/);
  assert.match(html, /max-height:400px/);
  assert.match(html, /max-width:100%/);
  assert.match(html, /object-fit:contain/);
  assert.doesNotMatch(html, /height="400"/);
  assert.doesNotMatch(html, /height="430"/);
  assert.match(html, /display:block/);
  assert.equal(tv.safeImg("javascript:alert(1)"), "");
});

test("posters keep Highlights order and only the first is visible", () => {
  const tv = loadTv();
  const first = tv.posterCard({ id: "1", title: "First", promoPrice: "Now £1.00", image: "https://example.com/a.jpg", kind: "offer" }, 0, true);
  const second = tv.posterCard({ id: "2", title: "Second", promoPrice: "Now £2.00", image: "https://example.com/b.jpg", kind: "offer" }, 1, false);
  assert.match(first, /id="tvposter0"/);
  assert.match(first, /display:block/);
  assert.match(second, /id="tvposter1"/);
  assert.match(second, /display:none/);
  const joined = first + second;
  assert.ok(joined.indexOf("First") < joined.indexOf("Second"));
});

test("the two Smirnoff 70CL offers keep separate display names", () => {
  const built = render({
    updated: "24 December 2026, 9:14am",
    updated_iso: "2026-12-24T09:14:00+00:00",
    promotions: [
      { id: "till-15247", title: "Smirnoff R/b Crush 18.99 and 4 more", headline: "Smirnoff 70CL", deal: "Now £16.99", department: "Alcohol", start_iso: "2026-01-01T00:00:00+00:00", end_iso: "2027-01-03T23:59:59+00:00" },
      { id: "till-15246", title: "Smirnoff Red PM1759 and 1 more", headline: "Smirnoff 70CL", deal: "Now £14.99", department: "Alcohol", start_iso: "2026-01-01T00:00:00+00:00", end_iso: "2027-01-03T23:59:59+00:00" },
    ],
  });
  assert.match(built.html, /Smirnoff flavours 70CL/);
  assert.match(built.html, /Smirnoff Red and Vodka 70CL/);
  assert.match(built.html, /Now £16\.99/);
  assert.match(built.html, /Now £14\.99/);
  assert.doesNotMatch(built.html, />Smirnoff 70CL</);
});
