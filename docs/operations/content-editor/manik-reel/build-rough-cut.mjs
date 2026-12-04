// Builds a rough cut from draft-plan.json with ffmpeg.
// Usage: node build-rough-cut.mjs <out-dir> [name]
// Clips land at 1920x1080 30 fps. Non-16:9 footage sits on a blurred copy of itself.
// Slow parts play at 50% with motion interpolation. Music is mixed under game sound
// and ducked under voice segments.
// ponytail: hard 100%->50% steps and a simple duck curve; smooth ramps, markers and
// fine mix belong in Premiere.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const SRC = "/Users/singleton23/Downloads/Basketball/";
const FONTS = "/Users/singleton23/Library/Fonts/";
const here = new URL(".", import.meta.url).pathname;
const plan = JSON.parse(readFileSync(join(here, "draft-plan.json")));
const ranking = JSON.parse(readFileSync(join(here, "clip-ranking.json")));
const [out, name = "manik-rough-cut"] = process.argv.slice(2);
if (!out) throw new Error("Pass an output folder.");
mkdirSync(join(out, "parts"), { recursive: true });

const probe = (f) => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_format", "-show_streams", "-of", "json", f]));
const ff = (args) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: "inherit" });
const py = (code, ...args) => execFileSync("python3", ["-I", "-c", code, ...args]);
// Lead-in silence as its own stream; adelay drops it in these graphs.
const lead = (sec, label) => `anullsrc=r=48000:cl=stereo,atrim=0:${sec}[${label}]`;
const fileOf = (id) => SRC + ranking.clips.find((x) => x.id === id).file;
const ENC = ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-r", "30",
  "-c:a", "pcm_s16le", "-ar", "48000", "-ac", "2"];
const FIT = "split[f][g];[g]scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,gblur=sigma=40,eq=brightness=-0.12[bg];" +
  "[f]scale=1920:1080:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p";

// Title cards: name and facts on the left, a pro photo fading in from the right.
const CARD_PY = `
from PIL import Image, ImageDraw, ImageFont, ImageOps, ImageFilter
import sys, json
out, photo, lines = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
W, H = 1920, 1080
im = Image.new("RGB", (W, H), (10, 10, 13))
p = ImageOps.exif_transpose(Image.open(photo)).convert("RGB")
p = p.resize((round(p.width * H / p.height), H))
x0 = W - p.width
mask = Image.new("L", p.size, 255); md = ImageDraw.Draw(mask)
for i in range(260): md.line([(i, 0), (i, H)], fill=round(255 * i / 260))
im.paste(p, (x0, 0), mask)
d = ImageDraw.Draw(im)
f = lambda n, s: ImageFont.truetype("${FONTS}" + n, s)
name, rows = lines[0], lines[1:]
d.text((150, 330), name.upper(), font=f("BarlowCondensed-Black.ttf", 168), fill=(248, 248, 250))
d.rectangle([150, 540, 270, 548], fill=(124, 92, 255))
y = 590
for r in rows:
    d.text((150, y), r, font=f("BarlowCondensed-SemiBold.ttf", 64), fill=(225, 225, 232)); y += 86
im.save(out)`;

// Captions: one line, white on a soft dark band, lower left.
const CAP_PY = `
from PIL import Image, ImageDraw, ImageFont
import sys
out, text = sys.argv[1], sys.argv[2]
im = Image.new("RGBA", (1920, 1080), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
fnt = ImageFont.truetype("${FONTS}BarlowCondensed-Bold.ttf", 72)
w = d.textlength(text, font=fnt)
d.rounded_rectangle([110, 870, 110 + w + 80, 970], 10, fill=(0, 0, 0, 150))
d.text((150, 878), text, font=fnt, fill=(255, 255, 255, 255))
im.save(out)`;

function captionInput(seg, file) {
  if (!seg.caption) return { args: [], chain: (v) => v };
  const png = file.replace(/\.\w+$/, "-caption.png");
  py(CAP_PY, png, seg.caption);
  const at = seg.caption_at ?? 0.3;
  return {
    args: ["-loop", "1", "-t", String(seg.dur), "-i", png],
    chain: (v, idx) => `${v};[${idx}:v]format=rgba,fade=in:st=${at}:d=0.35:alpha=1[cap];[vb][cap]overlay=0:0:format=auto,format=yuv420p`,
  };
}

function card(seg, file) {
  const png = file.replace(/\.\w+$/, ".png");
  const P = SRC + "Manik Travel Bball Professional Photos 2026/";
  const [photo, lines] = seg.role === "open"
    ? [P + "DSC_9670.jpg", ["Manik Singh", "#34  |  Point Guard", "Basketball, 5 years", "Class of 2031"]]
    : [P + "DSC_0378.jpg", ["Manik Singh", "manikpaulsingh@gmail.com"]];
  py(CARD_PY, png, photo, JSON.stringify(lines));
  const d = seg.dur;
  let audio = ["-f", "lavfi", "-t", String(d), "-i", "anullsrc=r=48000:cl=stereo"], af = "[1:a]anull[a]";
  if (seg.audio_pre) {
    // Near silence, then the room fades up into the next clip.
    const { id, from, fade_in } = seg.audio_pre;
    audio = ["-ss", String(from), "-t", String(d), "-i", fileOf(id)];
    af = `[1:a]aresample=48000,loudnorm=I=-20:TP=-2,aresample=48000,asetpts=PTS-STARTPTS,afade=in:st=${d - fade_in}:d=${fade_in}:curve=exp[a]`;
  }
  if (seg.audio_dribble) {
    // A few clean dribbles in the quiet before the room comes up.
    const { id, from, to, at } = seg.audio_dribble, ms = Math.round(at * 1000);
    audio.push("-ss", String(from), "-t", String(to - from), "-i", fileOf(id));
    af = af.replace("[a]", "[room]") + `;[2:a]aresample=48000,highpass=f=50,volume=0.9,afade=out:st=${to - from - 0.15}:d=0.15,` +
      `asetpts=PTS-STARTPTS[d0];${lead(at, "ds")};[ds][d0]concat=n=2:v=0:a=1,apad=whole_dur=${d}[drib];[room][drib]amix=inputs=2:duration=first:normalize=0[a]`;
  }
  ff(["-loop", "1", "-t", String(d), "-i", png, ...audio, "-filter_complex",
    `[0:v]fade=in:st=0:d=0.4,fade=out:st=${d - 0.25}:d=0.25,format=yuv420p[v];${af}`,
    "-map", "[v]", "-map", "[a]", "-t", String(d), ...ENC, file]);
}

function photo(seg, file) {
  const n = Math.round(seg.dur * 30);
  const inputs = ["-loop", "1", "-framerate", "30", "-t", String(seg.dur), "-i", SRC + seg.file];
  let af = `anullsrc=r=48000:cl=stereo,atrim=0:${seg.dur}[a]`;
  if (seg.audio_over) {
    const { id, from, to, at } = seg.audio_over;
    inputs.push("-ss", String(from), "-t", String(to - from), "-i", fileOf(id));
    af = `[1:a]aresample=48000,loudnorm=I=-16:TP=-2,aresample=48000,asetpts=PTS-STARTPTS,afade=in:d=0.08,afade=out:st=${to - from - 0.12}:d=0.12[c0];${lead(at, "cs")};[cs][c0]concat=n=2:v=0:a=1,apad=whole_dur=${seg.dur}[a]`;
  }
  // Slow push-in, about 5% over the shot.
  const v = `[0:v]${FIT},scale=2304:1296,zoompan=z='1+0.05*on/${n}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1920x1080:fps=30,format=yuv420p[v]`;
  ff([...inputs, "-filter_complex", `${v};${af}`, "-map", "[v]", "-map", "[a]", "-t", String(seg.dur), ...ENC, file]);
}

function clip(seg, file) {
  const c = ranking.clips.find((x) => x.id === seg.id);
  const src = SRC + c.file;
  const p = probe(src);
  const len = Number(p.format.duration);
  const hasAudio = p.streams.some((s) => s.codec_type === "audio");
  const slow = seg.slow ?? 0;
  const srcDur = seg.dur - slow / 2; // slow seconds use half as much source
  const best = seg.best ?? c.best_moment;
  const start = Math.max(0, Math.min(seg.in ?? best - 0.6 * srcDur, len - srcDur));
  const end = start + srcDur;
  const s0 = Math.max(start, Math.min(seg.slow_at ?? best - slow / 4, end - slow / 2)), s1 = s0 + slow / 2;
  const cap = captionInput(seg, file);
  const tail = seg.caption ? "[vb]" : "[v]";
  let v = slow
    ? `[0:v]fps=30,split=3[a][b][c];[a]trim=${start}:${s0},setpts=PTS-STARTPTS[a1];` +
      `[b]trim=${s0}:${s1},setpts=2*(PTS-STARTPTS),minterpolate=fps=30:mi_mode=mci:mc_mode=aobmc:vsbmc=1[b1];` +
      `[c]trim=${s1}:${end},setpts=PTS-STARTPTS[c1];[a1][b1][c1]concat=n=3:v=1:a=0,${FIT}${tail}`
    : `[0:v]fps=30,trim=${start}:${end},setpts=PTS-STARTPTS,${FIT}${tail}`;
  v = cap.chain(v, 1) + (seg.caption ? "[v]" : "");
  const level = seg.voice ? "loudnorm=I=-16:TP=-2" : "loudnorm=I=-20:TP=-2";
  const a = !hasAudio ? `anullsrc=r=48000:cl=stereo,atrim=0:${seg.dur}[a]`
    : slow
      ? `[0:a]aresample=48000,asplit=3[x][y][z];[x]atrim=${start}:${s0},asetpts=PTS-STARTPTS[x1];` +
        `[y]atrim=${s0}:${s1},asetpts=PTS-STARTPTS,atempo=0.5[y1];[z]atrim=${s1}:${end},asetpts=PTS-STARTPTS[z1];` +
        `[x1][y1][z1]concat=n=3:v=0:a=1,${level}[a]`
      : `[0:a]aresample=48000,atrim=${start}:${end},asetpts=PTS-STARTPTS,${level}[a]`;
  ff(["-i", src, ...cap.args, "-filter_complex", `${v};${a}`, "-map", "[v]", "-map", "[a]", "-t", String(seg.dur), ...ENC, file]);
  return { src: c.file, in: +start.toFixed(2), out: +end.toFixed(2), slow: slow ? [+s0.toFixed(2), +s1.toFixed(2)] : null };
}

const list = [], log = [], voice = [];
let t = 0;
for (const [i, seg] of plan.segments.entries()) {
  const file = join(out, "parts", `${String(i + 1).padStart(2, "0")}-${seg.name.replace(/[^\w]+/g, "-")}.mov`);
  process.stdout.write(`${i + 1}. ${seg.name}\n`);
  const reuse = process.env.REUSE_PARTS && existsSync(file);
  const info = reuse ? {} : seg.kind === "card" ? (card(seg, file), {}) : seg.kind === "photo" ? (photo(seg, file), { src: seg.file }) : clip(seg, file);
  log.push({ n: i + 1, name: seg.name, id: seg.id ?? null, at: +t.toFixed(2), dur: seg.dur, ...info });
  if (seg.voice) voice.push([t, t + seg.dur]);
  t += seg.dur;
  list.push(`file '${file.replace(/'/g, "'\\''")}'`);
}
writeFileSync(join(out, "parts.txt"), list.join("\n") + "\n");
if (!process.env.REUSE_PARTS) writeFileSync(join(out, "cut-list.json"), JSON.stringify(log, null, 2) + "\n");

// Picture and game sound, joined.
const joined = join(out, "joined.mov");
ff(["-f", "concat", "-safe", "0", "-i", join(out, "parts.txt"), "-c", "copy", joined]);

// Music: 2 pieces of the song with a 1 s crossfade at the seam, ducked under voice.
const m = plan.music, total = t;
const lenA = m.seam_at - m.start_at + 0.5, lenB = total - m.seam_at + 0.5;
const duck = voice.map(([a, b]) => `(1-${1 - m.duck_gain}*clip(min((t-${a - 0.4})/0.4,(${b + 0.4}-t)/0.4),0,1))`).join("*") || "1";
const music = [
  `[1:a]atrim=${m.song_from}:${m.song_from + lenA},asetpts=PTS-STARTPTS[ma]`,
  `[1:a]atrim=${m.song_from_after_seam}:${m.song_from_after_seam + lenB},asetpts=PTS-STARTPTS[mb]`,
  // adelay/atrim drop the lead-in here, so the lead-in silence is a concat.
  `[ma][mb]acrossfade=d=1:c1=tri:c2=tri,afade=in:d=0.6[xf]`,
  `anullsrc=r=48000:cl=stereo,atrim=0:${m.start_at}[sil]`,
  `[sil][xf]concat=n=2:v=0:a=1,apad=whole_dur=${total},afade=out:st=${total - 1.5}:d=1.5,volume=${m.gain},volume='${duck}':eval=frame[mus]`,
  `[0:a][mus]amix=inputs=2:duration=first:normalize=0[mix]`,
].join(";");
const mixArgs = ["-i", joined, "-i", m.file, "-filter_complex", music];
// Two-pass loudness to land at -14 LUFS with peaks under -1 dBTP.
const meas = spawnSync("ffmpeg", ["-hide_banner", "-nostats", ...mixArgs.slice(0, -1), music + ";[mix]loudnorm=I=-14:TP=-2:LRA=10:print_format=json[o]",
  "-map", "[o]", "-f", "null", "-"]).stderr.toString();
const L = JSON.parse(meas.slice(meas.lastIndexOf("{"), meas.lastIndexOf("}") + 1));
const final = join(out, `${name}.mp4`);
ff([...mixArgs.slice(0, -1), music + `;[mix]loudnorm=I=-14:TP=-2:LRA=10:measured_I=${L.input_i}:measured_TP=${L.input_tp}:measured_LRA=${L.input_lra}:measured_thresh=${L.input_thresh}:offset=${L.target_offset}:linear=true,aresample=48000[o]`,
  "-map", "0:v", "-map", "[o]", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
  "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", final]);
console.log(final, `${total.toFixed(1)} s`);
