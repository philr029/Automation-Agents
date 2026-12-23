"""Writes the generated halves of docs/API.md and docs/DATABASE.md from the running code and schema.

Usage: . scripts/env.local.sh && apps/api/.venv/bin/python scripts/reference.py
"""
import os
import re
import sys
from collections import defaultdict
from pathlib import Path

import psycopg

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps/api"))
from blackforge.main import app  # noqa: E402

MARK = "<!-- generated below by scripts/reference.py -->"


def put(name: str, text: str) -> None:
    f = ROOT / "docs" / name
    f.write_text(f.read_text().split(MARK)[0] + MARK + "\n\n" + text.rstrip() + "\n")


groups: dict[str, list[str]] = defaultdict(list)
for path, ops in sorted(app.openapi()["paths"].items()):
    area = path.split("/")[2] if path.startswith("/v1/") else "service"
    for method, op in ops.items():
        what = (op.get("description") or op.get("summary") or "").split("\n")[0].replace("|", "\\|")
        groups[area].append(f"| `{method.upper()}` | `{path}` | {what} |")
put("API.md", "\n\n".join(f"### {k}\n\n| Method | Path | Purpose |\n| --- | --- | --- |\n" + "\n".join(v) for k, v in sorted(groups.items())))

AREAS = [
    ("Identity and access", "organisations profiles roles permissions role_permissions memberships invitations app_settings audit_events notifications"),
    ("Assessments", "clients projects engagements authorisations assets checklist_items findings retests risks tasks notes software_inventory"),
    ("Operations and forensics", "alerts incidents incident_events log_imports log_events captures cases evidence custody_events evidence_links files"),
    ("Intelligence", "intel_feeds advisories saved_advisories watchlist_items attack_techniques attack_coverage integrations msft_snapshots"),
    ("Learning", "learning_paths lessons flashcards questions question_answers lesson_progress lesson_notes flashcard_reviews question_attempts study_sessions learning_goals certifications xp_events achievements user_achievements external_progress labs lab_answers lab_attempts"),
    ("Knowledge, reports, automation, AI and tools", "kb_folders kb_articles kb_versions kb_links reports jobs schedules workflows workflow_runs ai_conversations ai_messages ai_usage tool_usage tool_favourites dashboard_layouts"),
]
with psycopg.connect(os.environ["BF_DATABASE_URL"]) as c:
    fks = c.execute("""select conrelid::regclass::text, confrelid::regclass::text, array(select attname from pg_attribute where attrelid=conrelid and attnum=any(conkey))
        from pg_constraint where contype='f' and connamespace='public'::regnamespace""").fetchall()
    cols = defaultdict(list)
    for t, n, ty, nn in c.execute("""select c.relname, a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull from pg_class c join pg_attribute a on a.attrelid=c.oid
        where c.relnamespace='public'::regnamespace and c.relkind='r' and a.attnum>0 and not a.attisdropped order by 1, a.attnum"""): cols[t].append((n, ty, nn))
    policies = c.execute("select count(*) from pg_policies where schemaname='public'").fetchone()[0]
out = [f"{len(cols)} tables, {policies} row-level security policies. Links to `organisations` and `auth.users` are left out of the diagrams because nearly every table has them."]
listed = set()
for title, names in AREAS:
    ts = names.split(); listed |= set(ts); rel = [f"  {b} ||--o{{ {a} : {'_'.join(k for k in ks if k != 'org_id') or 'org_id'}" for a, b, ks in sorted(fks) if a in ts and b not in ("organisations", "auth.users")]
    out += [f"### {title}", "```mermaid\nerDiagram\n" + "\n".join(rel) + "\n```" if rel else "", "| Table | Columns (* required) |\n| --- | --- |\n" + "\n".join(f"| `{t}` | {', '.join(f'{n}{"*" if nn else ""}' for n, _, nn in cols[t])} |" for t in ts)]
missing = set(cols) - listed
if missing: sys.exit(f"Add these tables to AREAS: {sorted(missing)}")
put("DATABASE.md", re.sub(r"\n{3,}", "\n\n", "\n\n".join(out)))
print("ok")
