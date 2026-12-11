#!/usr/bin/env node
// Links every shared skill into .claude/skills so Claude Code sessions,
// including cloud sessions, load the same skills Codex reads.
// Usage: node scripts/sync-claude-skills.mjs [--check]
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const target = path.join(root, ".claude", "skills");
const check = process.argv.includes("--check");

const sources = [
  ".agents/skills",
  "skills",
  ...fs.readdirSync(path.join(root, "plugins"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join("plugins", entry.name, "skills")),
];

const wanted = new Map();
for (const source of sources) {
  const dir = path.join(root, source);
  if (!fs.existsSync(dir)) continue;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (!fs.existsSync(path.join(dir, entry.name, "SKILL.md"))) continue;
    if (wanted.has(entry.name)) {
      throw new Error(`Duplicate skill name "${entry.name}": ${wanted.get(entry.name)} and ${source}`);
    }
    wanted.set(entry.name, path.join(source, entry.name));
  }
}

const problems = [];
if (!check) fs.mkdirSync(target, { recursive: true });
const existing = fs.existsSync(target) ? fs.readdirSync(target) : [];

for (const name of existing) {
  if (wanted.has(name)) continue;
  const linkPath = path.join(target, name);
  if (!fs.lstatSync(linkPath).isSymbolicLink()) continue;
  if (check) problems.push(`stale link: .claude/skills/${name}`);
  else fs.unlinkSync(linkPath);
}

for (const [name, relSource] of [...wanted].sort()) {
  const linkPath = path.join(target, name);
  const linkTarget = path.relative(target, path.join(root, relSource));
  let current = null;
  try {
    current = fs.readlinkSync(linkPath);
  } catch {
    current = null;
  }
  if (current === linkTarget) continue;
  if (check) {
    problems.push(`missing or wrong link: .claude/skills/${name} -> ${linkTarget}`);
    continue;
  }
  fs.rmSync(linkPath, { force: true });
  fs.symlinkSync(linkTarget, linkPath, "dir");
}

if (check && problems.length) {
  console.error(problems.join("\n"));
  console.error("Run: node scripts/sync-claude-skills.mjs");
  process.exit(1);
}
console.log(`${check ? "Checked" : "Linked"} ${wanted.size} shared skills in .claude/skills`);
