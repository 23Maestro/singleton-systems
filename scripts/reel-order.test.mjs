import assert from "node:assert/strict";
import test from "node:test";
import { acceptPulled, checkLists, checkOrder, loadSharedOrder, mergeOrder, saveSharedOrder, pageKey, moveToSpot, allIn } from "../lib/reel-order.ts";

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

test("a duplicate that replaces a missing play is refused", () => {
  assert.equal(checkLists(reel, { timeline: ["A01", "A01"], bench: ["A03"], trashed: [] }), null);
});

// Fake Supabase Storage: list, read, and create-only writes that refuse a taken name
// with the real reply seen on Dec 4 (HTTP 400, code KeyAlreadyExists).
function fakeStorage() {
  const files = new Map();
  process.env.SUPABASE_URL = "https://fake.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "k";
  globalThis.fetch = async (url, init = {}) => {
    const path = decodeURIComponent(new URL(url).pathname.replace("/storage/v1/object/", ""));
    if (path === "list/reel-orders") {
      const { prefix } = JSON.parse(init.body);
      const names = [...files.keys()].filter((k) => k.startsWith(`reel-orders/${prefix}`)).map((k) => k.slice(`reel-orders/${prefix}`.length)).sort().reverse();
      return Response.json(names.slice(0, 1).map((name) => ({ name })));
    }
    if (init.method === "POST") {
      if (files.has(path)) return Response.json({ statusCode: "409", error: "Duplicate", code: "KeyAlreadyExists" }, { status: 400 });
      files.set(path, init.body);
      return Response.json({ Key: path });
    }
    const body = files.get(path.replace("authenticated/", ""));
    return body ? new Response(body) : new Response("not found", { status: 404 });
  };
}

const token = "aaaaaaaaaaaaaaaaaaaaaaaa";
const listsA = { timeline: ["A02", "A01"], bench: ["A03"], trashed: [] };
const listsB = { timeline: ["A01", "A02"], bench: ["A03"], trashed: [] };

test("each save becomes the next version", async () => {
  fakeStorage();
  assert.equal((await saveSharedOrder(token, listsA, 0)).version, 1);
  const saved = await loadSharedOrder(token);
  assert.equal(saved.version, 1);
  assert.deepEqual(saved.timeline, ["A02", "A01"]);
});

test("a late save built on an old version cannot replace a newer one", async () => {
  fakeStorage();
  await saveSharedOrder(token, listsB, 0);            // version 1
  assert.equal((await saveSharedOrder(token, listsA, 1)).version, 2); // newer move lands first
  assert.deepEqual(await saveSharedOrder(token, listsB, 1), { ok: false }); // older one arrives late
  const saved = await loadSharedOrder(token);
  assert.equal(saved.version, 2);
  assert.deepEqual(saved.timeline, ["A02", "A01"]);
});

test("the page takes a pulled order only when it is newer, nothing is unsaved and no play is being dragged", () => {
  const fresh = { pulledVersion: 5, knownVersion: 4, unsaved: false, dragging: false };
  assert.equal(acceptPulled(fresh), true);
  assert.equal(acceptPulled({ ...fresh, pulledVersion: 4 }), false); // same age
  assert.equal(acceptPulled({ ...fresh, pulledVersion: 3 }), false); // older
  assert.equal(acceptPulled({ ...fresh, unsaved: true }), false);    // local move not saved yet
  assert.equal(acceptPulled({ ...fresh, dragging: true }), false);   // mid-drag
});

test("page keys: Space plays, ? opens the shortcut box, Delete does nothing, and Space does nothing while the box is open", () => {
  const key = (k, extra = {}) => ({ key: k, code: k === " " ? "Space" : "", shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, ...extra });
  const free = { typing: false, busy: false, helpOpen: false };
  assert.equal(pageKey(key(" "), free), "play");
  assert.equal(pageKey(key(" ", { shiftKey: true }), free), "play");
  assert.equal(pageKey(key("Delete"), free), null);
  assert.equal(pageKey(key("Backspace"), free), null);
  assert.equal(pageKey(key("?", { shiftKey: true }), free), "help");
  const open = { ...free, helpOpen: true };
  assert.equal(pageKey(key(" "), open), null);
  assert.equal(pageKey(key("Delete"), open), null);
  assert.equal(pageKey(key("?", { shiftKey: true }), open), "help");
  assert.equal(pageKey(key("?"), { ...free, typing: true }), null);
  assert.equal(pageKey(key("?"), { ...free, busy: true }), null);
  assert.equal(pageKey(key(" ", { metaKey: true }), free), null);
});

test("typing a spot number moves the play there", () => {
  const order = ["A", "B", "C", "D", "E"];
  assert.deepEqual(moveToSpot(order, "E", "2"), ["A", "E", "B", "C", "D"]);
  assert.deepEqual(moveToSpot(order, "A", "4"), ["B", "C", "D", "A", "E"]);
  assert.deepEqual(moveToSpot(order, "B", "99"), ["A", "C", "D", "E", "B"]);
  assert.deepEqual(moveToSpot(order, "C", "0"), ["C", "A", "B", "D", "E"]);
  assert.equal(moveToSpot(order, "C", "abc"), order);
  assert.equal(moveToSpot(order, "C", ""), order);
  assert.equal(moveToSpot(order, "C", "3"), order);
  assert.equal(moveToSpot(order, "Z", "1"), order);
});

test("Enter does nothing on the page; it only confirms inside the spot box", () => {
  const key = (k) => ({ key: k, code: "", shiftKey: false, metaKey: false, ctrlKey: false, altKey: false });
  assert.equal(pageKey(key("Enter"), { typing: false, busy: false, helpOpen: false }), null);
});

test("every play goes in the reel: extra and trashed plays go at the end", () => {
  assert.deepEqual(allIn({ timeline: ["A02", "A01"], bench: ["A03"], trashed: ["A04"] }), { timeline: ["A02", "A01", "A03", "A04"], bench: [], trashed: [] });
  const done = { timeline: ["A01", "A02"], bench: [], trashed: [] };
  assert.equal(allIn(done), done);
});
