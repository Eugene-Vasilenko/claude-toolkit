#!/usr/bin/env node
// Prints the path of the review plugin's forked-review.mjs, or exits 1 with a message.
// Order: installed_plugins.json (review@claude-toolkit first, then project/local scope over user,
// newest lastUpdated), then the sibling plugin in this checkout. Usage: find-review-runner.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = "skills/pr/scripts/forked-review.mjs";
const found = (p) => { console.log(p); process.exit(0); };

const registry = path.join(os.homedir(), ".claude/plugins/installed_plugins.json");
if (fs.existsSync(registry)) {
  let data = {};
  try { data = JSON.parse(fs.readFileSync(registry, "utf8")); }
  catch (e) { console.error(`find-review-runner: cannot parse ${registry}, trying the sibling checkout: ${e.message}`); }
  const cwd = fs.realpathSync(process.cwd());
  const score = (r) => {
    if (!r || typeof r !== "object") return -1;
    if (r.projectPath && (cwd === r.projectPath || cwd.startsWith(r.projectPath + path.sep))) {
      return r.scope === "local" ? 4 : 3;
    }
    return r.scope === "user" ? 2 : 1;
  };
  const entries = Object.entries(data.plugins || data)
    .filter(([k]) => /^review(@|$)/.test(k))
    .sort(([a], [b]) => (b === "review@claude-toolkit") - (a === "review@claude-toolkit"));
  for (const [, v] of entries) {
    const list = (Array.isArray(v) ? v : [v]).filter(Boolean).sort((a, b) =>
      score(b) - score(a) || String(b.lastUpdated || "").localeCompare(String(a.lastUpdated || "")));
    for (const rec of list) {
      const candidate = path.join(rec.installPath || "", SCRIPT);
      if (fs.existsSync(candidate)) found(candidate);
    }
  }
}

const sibling = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../review", SCRIPT);
if (fs.existsSync(sibling)) found(sibling);

console.error("find-review-runner: forked-review.mjs not found; the review plugin (review@claude-toolkit) is required");
process.exit(1);
