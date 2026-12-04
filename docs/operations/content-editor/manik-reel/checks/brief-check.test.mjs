import test from "node:test";
import assert from "node:assert/strict";
import { checkPlan } from "./brief-check.mjs";

// A hand-built plan that follows the brief. Times are timeline seconds.
// Total 90 s: open 6, current 24, growth 10, hype 20, now 16, next 12, close 2.
const good = () => ({
  songs: ["Production track A"],
  segments: [
    { kind: "card", role: "open", dur: 3.5 },
    { kind: "clip", id: "M073", section: "open", year: 2026, dur: 2.5 },
    { kind: "clip", id: "M097", section: "current", year: 2025, dur: 12 },
    { kind: "clip", id: "M027", section: "current", year: 2026, dur: 12, slow: 2 },
    { kind: "clip", id: "M065", section: "growth", year: 2023, tags: ["championship-2023"], dur: 5 },
    { kind: "clip", id: "M069", section: "growth", year: 2024, dur: 5 },
    { kind: "clip", id: "M006", section: "hype", year: 2025, dur: 20 },
    { kind: "clip", id: "M099", section: "now", year: 2026, dur: 10 },
    { kind: "clip", id: "M040", section: "now", year: 2026, vertical: true, background: true, dur: 6 },
    { kind: "clip", id: "M105", section: "next", year: 2026, dur: 12 },
    { kind: "card", role: "close", dur: 2 },
  ],
});
const rules = (plan) => checkPlan(plan).map((f) => f.rule);

test("a plan that follows the brief passes", () => {
  assert.deepEqual(checkPlan(good()), []);
});

test("a reel far from 90 seconds fails", () => {
  const p = good();
  p.segments.find((s) => s.section === "hype").dur = 60; // 130 s total
  assert.ok(rules(p).includes("length"));
});

test("an opening card outside 3–4 s fails", () => {
  const p = good();
  p.segments[0].dur = 6;
  p.segments.find((s) => s.section === "hype").dur = 17.5; // keep 90 s
  assert.deepEqual(rules(p), ["open-card"]);
});

test("a closing card that is not last or not 2 s fails", () => {
  const p = good();
  const close = p.segments.pop();
  p.segments.splice(1, 0, close); // card moved to the start
  assert.ok(rules(p).includes("close-card"));
  const q = good();
  q.segments.at(-1).dur = 4;
  q.segments.find((s) => s.section === "hype").dur = 18;
  assert.deepEqual(rules(q), ["close-card"]);
});

test("growth outside 8–12 s fails", () => {
  const p = good();
  p.segments.find((s) => s.id === "M069").dur = 10; // growth 15 s
  p.segments.find((s) => s.section === "hype").dur = 15;
  assert.deepEqual(rules(p), ["growth"]);
});

test("a plan without the 2023 championship fails", () => {
  const p = good();
  delete p.segments.find((s) => s.id === "M065").tags;
  assert.deepEqual(rules(p), ["championship-2023"]);
});

test("less than 75% recent footage fails", () => {
  // Footage is 84.5 s; 10 s old. Make the hype clip old: 30 s old = 64% recent.
  const p = good();
  p.segments.find((s) => s.section === "hype").year = 2022;
  assert.deepEqual(rules(p), ["recent-share"]);
});

test("old footage in the first 20 s fails", () => {
  const p = good();
  p.segments.find((s) => s.id === "M097").year = 2022;
  assert.ok(rules(p).includes("strong-start"));
});

test("an old tip-off in the open is allowed; the brief asks for one there", () => {
  const p = good();
  p.segments[1] = { kind: "clip", id: "M073", section: "open", year: 2023, tags: ["tip-off"], dur: 2.5 };
  assert.deepEqual(rules(p), []);
  p.segments[1].section = "current"; // same clip outside the open still fails
  assert.ok(rules(p).includes("strong-start"));
});

test("the same play used twice fails, including byte-identical copies", () => {
  const p = good();
  p.segments.find((s) => s.id === "M099").id = "M097";
  assert.deepEqual(rules(p), ["repeat"]);
  const q = good();
  q.segments.find((s) => s.id === "M099").id = "M013"; // same file as M004
  q.segments.find((s) => s.id === "M097").id = "M004";
  assert.deepEqual(checkPlan(q, { sameFile: [["M004", "M013"]] }).map((f) => f.rule), ["repeat"]);
});

test("a vertical clip without a background fails", () => {
  const p = good();
  p.segments.find((s) => s.vertical).background = false;
  assert.deepEqual(rules(p), ["vertical"]);
});

test("long or heavy slow motion fails", () => {
  const p = good();
  p.segments.find((s) => s.id === "M027").slow = 5;
  assert.deepEqual(rules(p), ["slow-motion"]);
});

test("zero or several songs fail", () => {
  const p = good();
  p.songs = ["A", "B"];
  assert.deepEqual(rules(p), ["one-song"]);
  p.songs = [];
  assert.deepEqual(rules(p), ["one-song"]);
});

test("stats on screen without verified stats fail", () => {
  const p = good();
  p.segments.find((s) => s.section === "now").text = "18 PPG";
  p.segments.find((s) => s.section === "now").stats = true;
  assert.deepEqual(rules(p), ["stats"]);
});

// Seam 2: the exported file. Input is ffprobe facts plus ebur128 loudness.
import { checkExport } from "./brief-check.mjs";
const goodExport = () => ({
  format: "mov,mp4,m4a,3gp,3g2,mj2", ext: "mp4", duration: 90.2,
  video: { codec: "h264", width: 1920, height: 1080 },
  audio: { codec: "aac" },
  loudness: { integrated: -14.2, truePeak: -1.4, range: 6 },
});
const exportRules = (e) => checkExport(e).map((f) => f.rule);

test("a good export passes", () => {
  assert.deepEqual(checkExport(goodExport()), []);
});

test("wrong size, codec or container fails", () => {
  const e = goodExport();
  e.video.height = 1920; e.video.width = 1080;
  assert.deepEqual(exportRules(e), ["frame"]);
  const c = goodExport();
  c.video.codec = "hevc";
  assert.deepEqual(exportRules(c), ["codec"]);
  const m = goodExport();
  m.ext = "mov";
  assert.deepEqual(exportRules(m), ["container"]);
});

test("missing sound or uneven, clipped sound fails", () => {
  const e = goodExport();
  e.audio = null;
  assert.ok(exportRules(e).includes("audio"));
  const l = goodExport();
  l.loudness = { integrated: -24, truePeak: 0.3, range: 15 };
  assert.deepEqual(exportRules(l), ["loudness"]);
});

test("an export far from 90 seconds fails", () => {
  const e = goodExport();
  e.duration = 140;
  assert.deepEqual(exportRules(e), ["length"]);
});

test("a real file is read with ffprobe and checked", async () => {
  const { readExport } = await import("./brief-check.mjs");
  // Manik's own 2026 reel: 1280x720 .mov, 119 s, no sound track.
  const e = await readExport("/Users/singleton23/Downloads/Basketball/Manik Basketball Highlight 2026.mov");
  assert.deepEqual(checkExport(e).map((f) => f.rule), ["frame", "container", "length", "audio"]);
});

test("a real file with sound gets loudness numbers", async () => {
  const { readExport } = await import("./brief-check.mjs");
  const e = await readExport("/Users/singleton23/Downloads/Basketball/Manik Must Include Bball Highlights/Coach Pep Talk.MOV");
  for (const k of ["integrated", "truePeak", "range"]) assert.equal(typeof e.loudness[k], "number");
});
