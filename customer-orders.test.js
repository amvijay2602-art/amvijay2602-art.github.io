/* Customer order acceptance: place, staff report, owner accept or reject. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const Orders = require("./customer-orders.js");

const NOW = "2026-12-06T18:00:00.000Z";
const LATER = "2026-12-06T18:05:00.000Z";

function sample(extra) {
  return Object.assign({
    customerName: "Amina Khan",
    contact: "07700900123",
    fulfilment: "pickup",
    note: "Collect after 5",
    items: [{ name: "Semi skimmed milk", qty: 2 }, { name: "", qty: "" }, { name: "White bread", qty: "1" }]
  }, extra || {});
}

test("a customer order starts as New", () => {
  const res = Orders.place([], sample(), { now: NOW, id: "CO1", ref: "C7K2", customerToken: "phone-a" });
  assert.equal(res.error, undefined);
  assert.equal(res.order.status, "new");
  assert.equal(res.order.ref, "C7K2");
  assert.equal(Orders.statusText(res.order.status), "New");
  assert.equal(res.order.items.length, 2);
  assert.equal(res.order.items[0].qty, 2);
  assert.equal(res.order.fulfilment, "pickup");
  assert.equal(res.orders.length, 1);
});

test("the form asks for a name, a contact, pickup or delivery, and an item", () => {
  assert.match(Orders.place([], sample({ customerName: "  " }), { now: NOW }).error, /name/);
  assert.match(Orders.place([], sample({ contact: "12" }), { now: NOW }).error, /phone number or email/);
  assert.match(Orders.place([], sample({ fulfilment: "post" }), { now: NOW }).error, /pickup or delivery/);
  assert.match(Orders.place([], sample({ items: [{ name: "", qty: 1 }] }), { now: NOW }).error, /item/);
  assert.match(Orders.place([], sample({ items: [{ name: "Milk", qty: 0 }] }), { now: NOW }).error, /1 to 99/);
  const email = Orders.place([], sample({ contact: "amina@example.com", fulfilment: "delivery" }), { now: NOW, id: "CO2" });
  assert.equal(email.order.contact, "amina@example.com");
  assert.equal(email.order.fulfilment, "delivery");
});

test("staff report a new order, then the owner accepts or rejects it", () => {
  let list = Orders.place([], sample(), { now: NOW, id: "CO1", ref: "C7K2", customerToken: "phone-a" }).orders;
  assert.match(Orders.report(list, "CO1", "  ", LATER).error, /Sign in/);
  assert.match(Orders.accept(list, "CO1", LATER).error, /after staff/);
  assert.match(Orders.reject(list, "CO1", "No stock", LATER).error, /after staff/);

  const sent = Orders.report(list, "CO1", "Kani", LATER);
  assert.equal(sent.order.status, "reported");
  assert.equal(sent.order.reportedBy, "Kani");
  assert.equal(Orders.statusText(sent.order.status), "Reported by staff");
  assert.match(Orders.report(sent.orders, "CO1", "Kani", LATER).error, /Only a new order/);

  const accepted = Orders.accept(sent.orders, "CO1", "2026-12-06T18:06:00.000Z");
  assert.equal(accepted.order.status, "accepted");
  assert.equal(Orders.statusText(accepted.order.status), "Accepted");
  assert.match(Orders.accept(accepted.orders, "CO1", LATER).error, /after staff/);

  const rejected = Orders.reject(sent.orders, "CO1", "No", LATER);
  assert.match(rejected.error, /short reason/);
  const no = Orders.reject(sent.orders, "CO1", "Not in this week", "2026-12-06T18:07:00.000Z");
  assert.equal(no.order.status, "rejected");
  assert.equal(no.order.rejectReason, "Not in this week");
  assert.equal(Orders.statusText(no.order.status), "Rejected");
  assert.match(Orders.customerBlurb(no.order), /Not in this week/);
  assert.match(Orders.customerBlurb(sent.order), /Kani/);
});

test("the customer on this phone sees only their own orders", () => {
  const a = Orders.place([], sample(), { now: NOW, id: "A", customerToken: "phone-a" }).orders;
  const both = Orders.place(a, sample({ customerName: "Sam Lee" }), { now: LATER, id: "B", customerToken: "phone-b" }).orders;
  assert.deepEqual(Orders.forCustomer(both, "phone-a").map((o) => o.id), ["A"]);
  assert.equal(Orders.counts(both).new, 2);
});

test("a newer copy from the shop file wins, and an older copy does not", () => {
  const local = Orders.place([], sample(), { now: NOW, id: "CO1", ref: "C7K2" }).orders;
  const reported = Orders.report(local, "CO1", "Kani", LATER).orders;
  const stale = [{ id: "CO1", status: "new", updatedAt: NOW, createdAt: NOW }];
  assert.equal(Orders.merge(reported, stale)[0].status, "reported");
  const remote = [{ id: "CO1", status: "accepted", updatedAt: "2026-12-06T18:10:00.000Z", createdAt: NOW, ref: "C7K2" }];
  assert.equal(Orders.merge(reported, remote)[0].status, "accepted");
  const extra = Orders.merge(reported, [{ id: "CO9", status: "new", updatedAt: LATER, createdAt: LATER }]);
  assert.equal(extra.length, 2);
});

test("the sheet row is the order itself and the shop home still has the old tiles", () => {
  const order = Orders.place([], sample(), { now: NOW, id: "CO1", ref: "C7K2" }).order;
  const ev = Orders.sheetEvent(order);
  assert.equal(ev.t, "customer_order");
  assert.equal(ev.status, "new");
  assert.equal(ev.items[0].name, "Semi skimmed milk");
  const home = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  const login = fs.readFileSync(path.join(__dirname, "login.js"), "utf8");
  assert.match(home, /id="tileCustomerOrders"/);
  assert.match(home, /id="customerOrderView"/);
  assert.match(home, /id="orderReportView"/);
  assert.match(home, /id="tileOrders"/);
  assert.match(home, /id="tilePaper"/);
  assert.match(home, /id="tileMaster"/);
  assert.match(home, /BIRKHILL_ALLOW_CUSTOMER/);
  assert.match(login, /id = "bkCustomerOrder"/);
  assert.match(login, /Place a customer order/);
});
