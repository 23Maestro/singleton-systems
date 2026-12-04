// Checks a Manik reel cut plan against the client brief.
// Returns a list of { rule, message }. An empty list means the plan passes.
// Source: ../brief-requirements.md

const sum = (xs) => xs.reduce((a, s) => a + s.dur, 0);
const startOf = (segs, pick) => {
  const i = segs.findIndex(pick);
  return i < 0 ? Infinity : sum(segs.slice(0, i));
};

export function checkPlan(plan, { sameFile = [] } = {}) {
  const out = [];
  const fail = (rule, message) => out.push({ rule, message });
  const segs = plan.segments;

  const total = sum(segs);
  // Brief: "about 90 seconds or slightly more".
  if (total < 85 || total > 100) fail("length", `Reel is ${total} s. Aim for 85–100 s.`);

  // Brief: opening card 3–4 s, inside the 0–6 s open.
  const openAt = startOf(segs, (s) => s.kind === "card" && s.role === "open");
  const open = segs.find((s) => s.kind === "card" && s.role === "open");
  if (!open || open.dur < 3 || open.dur > 4 || openAt >= 6)
    fail("open-card", "Opening card must run 3–4 s and start in the first 6 s.");

  // Brief: closing card, last 2 s, name and email.
  const last = segs.at(-1);
  if (!(last?.kind === "card" && last.role === "close" && last.dur === 2))
    fail("close-card", "Closing card must be the last 2 s.");

  const clips = segs.filter((s) => s.kind === "clip");
  const recent = (s) => s.year >= 2025; // 2025–26 season and later

  // Brief: growth thread about 8–12 s.
  const growth = sum(clips.filter((s) => s.section === "growth"));
  if (growth < 8 || growth > 12) fail("growth", `Growth is ${growth} s. Keep it 8–12 s.`);

  // Brief: "Please include the 2023 first championship."
  if (!clips.some((s) => s.tags?.includes("championship-2023")))
    fail("championship-2023", "Add a 2023 first championship clip.");

  // Brief: about 75–80% recent footage. Only the floor is a hard rule.
  const share = sum(clips.filter(recent)) / sum(clips);
  if (share < 0.75)
    fail("recent-share", `Recent footage is ${Math.round(share * 100)}%. Keep it at 75% or more.`);

  // Brief: strongest current plays first; the first 15–20 s matter most.
  // The brief also asks for a tip-off in the open, so an old tip-off there is fine.
  const openTip = (s) => s.section === "open" && s.tags?.includes("tip-off");
  let t = 0;
  for (const s of segs) {
    if (t >= 20) break;
    if (s.kind === "clip" && !recent(s) && !openTip(s))
      fail("strong-start", `${s.id} is old footage in the first 20 s.`);
    t += s.dur;
  }

  // Brief: avoid repeated plays. sameFile lists byte-identical copies.
  const canon = new Map(sameFile.flatMap((g) => g.map((id) => [id, g[0]])));
  const seen = new Set();
  for (const s of clips) {
    const key = canon.get(s.id) ?? s.id;
    if (seen.has(key)) fail("repeat", `${s.id} repeats a play already in the reel.`);
    seen.add(key);
  }

  // Brief: vertical phone footage gets a background, never a stretch.
  for (const s of clips)
    if (s.vertical && !s.background) fail("vertical", `${s.id} is vertical with no background.`);

  // Brief: slow motion sparingly. Our limit: 3 s per move, 10% of the reel in all.
  const slow = clips.map((s) => s.slow ?? 0);
  if (slow.some((x) => x > 3) || slow.reduce((a, b) => a + b, 0) > total * 0.1)
    fail("slow-motion", "Keep each slow-motion move to 3 s and all of it under 10% of the reel.");

  // Brief: one song for the whole video.
  if (plan.songs?.length !== 1) fail("one-song", "Use exactly 1 song.");

  // Brief: no stats unless the family supplies verified stats.
  if (!plan.verifiedStats && segs.some((s) => s.stats))
    fail("stats", "Remove on-screen stats. None were verified.");

  return out;
}

// Checks the exported file. Input: facts from ffprobe and ffmpeg ebur128.
export function checkExport(e) {
  const out = [];
  const fail = (rule, message) => out.push({ rule, message });
  // Brief: 1920x1080, 16:9, MP4 (H.264), consistent audio levels.
  if (e.video?.width !== 1920 || e.video?.height !== 1080)
    fail("frame", `Frame is ${e.video?.width}x${e.video?.height}. Export 1920x1080.`);
  if (e.video?.codec !== "h264") fail("codec", `Video codec is ${e.video?.codec}. Use H.264.`);
  if (e.ext !== "mp4" || !e.format?.includes("mp4")) fail("container", "Export as .mp4.");
  if (e.duration < 85 || e.duration > 100) fail("length", `Export is ${e.duration} s. Aim for 85–100 s.`);
  if (!e.audio) fail("audio", "The export has no sound.");
  // Our limits: YouTube plays at about -14 LUFS. Range keeps clip levels even.
  const l = e.loudness;
  if (e.audio && (!l || l.integrated < -16 || l.integrated > -12 || l.truePeak > -1 || l.range > 10))
    fail("loudness", "Sound must sit at -16 to -12 LUFS, peak under -1 dBTP, range 10 LU or less.");
  return out;
}

// Reads export facts from a real file. Needs ffprobe and ffmpeg on PATH.
import { execFileSync, spawnSync } from "node:child_process";
import { extname } from "node:path";
export async function readExport(file) {
  const p = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-print_format", "json",
    "-show_format", "-show_streams", file]));
  const v = p.streams.find((s) => s.codec_type === "video");
  const a = p.streams.find((s) => s.codec_type === "audio");
  let loudness = null;
  if (a) {
    const log = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-vn",
      "-af", "ebur128=peak=true", "-f", "null", "-"]).stderr.toString();
    loudness = { integrated: num(log, /I:\s+(-?[\d.]+) LUFS/), truePeak: num(log, /Peak:\s+(-?[\d.]+) dBFS/),
      range: num(log, /LRA:\s+(-?[\d.]+) LU/) };
  }
  // Rotated phone video reports its stored size; apply the turn.
  const turned = Math.abs(v?.side_data_list?.find((d) => d.rotation != null)?.rotation ?? 0) === 90;
  return {
    format: p.format.format_name, ext: extname(file).slice(1).toLowerCase(),
    duration: Math.round(Number(p.format.duration) * 10) / 10,
    video: v && { codec: v.codec_name, width: turned ? v.height : v.width, height: turned ? v.width : v.height },
    audio: a ? { codec: a.codec_name } : null, loudness,
  };
}
const num = (s, re) => { const m = [...s.matchAll(new RegExp(re, "g"))].at(-1); return m ? Number(m[1]) : null; };

// CLI: node brief-check.mjs plan <plan.json> | export <file.mp4>
if (import.meta.url === `file://${process.argv[1]}`) {
  const [mode, path] = process.argv.slice(2);
  const { readFileSync } = await import("node:fs");
  const fails = mode === "plan"
    ? checkPlan(JSON.parse(readFileSync(path)), { sameFile: JSON.parse(readFileSync(new URL("../intake-manifest.json", import.meta.url))).exact_duplicate_groups })
    : checkExport(await readExport(path));
  for (const f of fails) console.log(`FAIL ${f.rule}: ${f.message}`);
  console.log(fails.length ? `${fails.length} brief check(s) failed.` : "All brief checks pass.");
  process.exit(fails.length ? 1 : 0);
}
