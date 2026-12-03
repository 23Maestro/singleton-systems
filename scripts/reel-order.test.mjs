import assert from "node:assert/strict";
import test from "node:test";
import { checkLists, checkOrder, mergeOrder } from "../lib/reel-order.ts";

const reel = { reel_id: "r", athlete: "A", timeline: [{ id: "A01", title: "a" }, { id: "A02", title: "b" }], bench: [{ id: "A03", title: "c" }] };

test("accepts a reordered list with a trashed bench play", () => {
  assert.deepEqual(checkOrder(reel, ["A02", "A01"], ["A03"]), { order: ["A02", "A01"], trashed: ["A03"] });
});

test("rejects unknown, repeated or empty picks", () => {
  assert.equal(checkOrder(reel, ["A01", "Z99"], []), null);
  assert.equal(checkOrder(reel, ["A01", "A01"], []), null);
  assert.equal(checkOrder(reel, ["A01"], ["A01"]), null);
  assert.equal(checkOrder(reel, [], []), null);
  assert.equal(checkOrder(reel, "A01", []), null);
});

test("shared order keeps the save and adds clips added since", () => {
  assert.deepEqual(mergeOrder(reel, { timeline: ["A02", "Z99"], bench: [], trashed: ["A01", "A02"] }), { timeline: ["A02"], bench: ["A03"], trashed: ["A01"] });
  assert.deepEqual(mergeOrder(reel, null), { timeline: ["A01", "A02"], bench: ["A03"], trashed: [] });
});

test("a shared save must hold every clip once", () => {
  assert.deepEqual(checkLists(reel, { timeline: ["A03", "A01"], bench: [], trashed: ["A02"] }), { timeline: ["A03", "A01"], bench: [], trashed: ["A02"] });
  assert.equal(checkLists(reel, { timeline: ["A01"], bench: ["A03"], trashed: [] }), null);
  assert.equal(checkLists(reel, { timeline: ["A01", "A01", "A02"], bench: ["A03"], trashed: [] }), null);
  assert.equal(checkLists(reel, { timeline: ["A01", "A02", "Z99"], bench: ["A03"], trashed: [] }), null);
  assert.equal(checkLists(reel, { timeline: ["A01", "A02", "A03"] }), null);
});
