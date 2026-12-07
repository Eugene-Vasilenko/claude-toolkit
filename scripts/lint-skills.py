#!/usr/bin/env python3
"""Check SKILL.md files against the limits in .claude/rules/skill-authoring.md.

Usage:
  scripts/lint-skills.py          lint every skill and the marketplace catalog
  scripts/lint-skills.py --hook   Claude Code PostToolUse hook: lint the edited skill only
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAX_BODY_LINES = 500
MAX_DESCRIPTION = 1024  # Agent Skills spec and API limit
MAX_LISTING = 1536  # Claude Code cuts description + when_to_use together here
FRONTMATTER = re.compile(r"\A---\r?\n(.*?)\r?\n---\r?\n?(.*)\Z", re.S)
FENCE = re.compile(r"^(```|~~~).*?^\1", re.S | re.M)
LINK = re.compile(r"\]\(([^)#\s]+)")
VAR_PATH = re.compile(r"\$\{(CLAUDE_SKILL_DIR|CLAUDE_PLUGIN_ROOT)\}(/[\w./-]*[\w-])")


def local_links(text):
    text = FENCE.sub("", text)  # example links inside code blocks are not references
    return [l for l in LINK.findall(text) if "://" not in l and not l.startswith("mailto:")]


def lint_skill(skill_md):
    import yaml  # lazy: the hook runs on every edit and must stay silent for non-skill files

    text = skill_md.read_text(encoding="utf-8")
    m = FRONTMATTER.match(text)
    if not m:
        return [f"{skill_md}: missing YAML frontmatter"]
    try:
        meta = yaml.safe_load(m[1])
    except yaml.YAMLError as e:
        return [f"{skill_md}: invalid frontmatter: {e}"]
    if not isinstance(meta, dict):
        return [f"{skill_md}: frontmatter is not a mapping"]
    body = m[2]
    errors = []

    desc = str(meta.get("description") or "").strip()
    when = str(meta.get("when_to_use") or "").strip()
    if not desc:
        errors.append(f"{skill_md}: description is missing")
    elif len(desc) > MAX_DESCRIPTION:
        errors.append(f"{skill_md}: description is {len(desc)} chars (max {MAX_DESCRIPTION})")
    if len(desc) + len(when) > MAX_LISTING:
        errors.append(f"{skill_md}: description + when_to_use is {len(desc) + len(when)} chars (max {MAX_LISTING})")

    body_lines = len(body.strip("\n").splitlines())
    if body_lines > MAX_BODY_LINES:
        errors.append(f"{skill_md}: body is {body_lines} lines (max {MAX_BODY_LINES}); move detail to references/")

    skill_dir = skill_md.parent
    plugin_dir = skill_dir.parent.parent
    for var, rel in VAR_PATH.findall(body):
        base = skill_dir if var == "CLAUDE_SKILL_DIR" else plugin_dir
        if not (base / rel.lstrip("/")).exists():
            errors.append(f"{skill_md}: ${{{var}}}{rel} does not exist")
    for link in local_links(body):
        target = (skill_dir / link).resolve()
        if not target.exists():
            errors.append(f"{skill_md}: broken link {link}")
        elif target.suffix == ".md" and skill_dir in target.parents:
            for nested in local_links(target.read_text(encoding="utf-8")):
                if nested.endswith(".md"):
                    errors.append(f"{target}: links to {nested}; keep references one level deep from SKILL.md")
    return errors


def lint_marketplace():
    catalog = json.loads((ROOT / ".claude-plugin/marketplace.json").read_text(encoding="utf-8"))
    listed = {Path(p["source"]).name for p in catalog.get("plugins", []) if isinstance(p.get("source"), str)}
    return [f"plugins/{d.name}: not listed in .claude-plugin/marketplace.json"
            for d in sorted((ROOT / "plugins").iterdir()) if d.is_dir() and d.name not in listed]


def main():
    if "--hook" in sys.argv:
        path = json.load(sys.stdin).get("tool_input", {}).get("file_path", "")
        if not path:
            return 0
        p = Path(path).resolve()
        skill_md = next((d / "SKILL.md" for d in [p, *p.parents]
                         if d.parent.name == "skills" and (d / "SKILL.md").is_file()), None)
        if not skill_md or (ROOT / "plugins") not in skill_md.parents:
            return 0
        errors = lint_skill(skill_md)
    else:
        errors = [e for f in sorted((ROOT / "plugins").glob("*/skills/*/SKILL.md")) for e in lint_skill(f)]
        errors += lint_marketplace()

    for e in errors:
        print(e, file=sys.stderr)
    return 2 if errors else 0  # exit 2 feeds stderr back to Claude in a PostToolUse hook


if __name__ == "__main__":
    sys.exit(main())
