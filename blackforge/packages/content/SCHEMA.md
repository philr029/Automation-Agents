# Content contract

All material is original. Never reproduce exam questions, vendor course text or paid material.
Files are plain JSON, synced to Postgres by `python -m blackforge.cli sync-content`.
Bodies are Markdown (headings start at `##`; fenced code allowed; no HTML).

## paths/<slug>.json
```json
{
  "slug": "networking-fundamentals", "title": "...", "summary": "one sentence",
  "domain": "Foundations|Administration|Certification|Defence|Governance|Cloud",
  "level": "beginner|intermediate|advanced", "order": 1,
  "certification": null,
  "disclaimer": null,
  "prerequisites": ["other-path-slug"],
  "lessons": [{
    "slug": "unique-within-path", "title": "...", "minutes": 12, "xp": 40,
    "objectives": ["..."], "body": "markdown",
    "flashcards": [{"front": "...", "back": "..."}],
    "questions": [{
      "slug": "unique-within-lesson", "type": "single|multi|scenario",
      "prompt": "markdown", "options": [{"id": "a", "text": "..."}],
      "answer": ["a"], "explanation": "why right AND why the tempting wrong one is wrong"
    }]
  }]
}
```
## labs/<slug>.json
```json
{
  "slug": "...", "title": "...", "summary": "...", "topic": "Identity|Email|Network|Endpoint|Cloud|Web|Response|Reporting",
  "level": "beginner|intermediate|advanced", "minutes": 25, "xp": 120, "order": 1,
  "scenario": "markdown intro", "objectives": ["..."],
  "evidence": [
    {"id": "signins", "title": "...", "kind": "table", "columns": ["..."], "rows": [["..."]]},
    {"id": "mail", "title": "...", "kind": "text", "language": "text|json|xml|ini|powershell", "content": "..."}
  ],
  "tasks": [
    {"id": "t1", "prompt": "...", "type": "single|multi", "options": [{"id":"a","text":"..."}], "answer": ["a"], "points": 10, "hint": "...", "explanation": "..."},
    {"id": "t2", "prompt": "...", "type": "text", "accept": ["198.51.100.24"], "points": 10, "hint": "...", "explanation": "..."},
    {"id": "t3", "prompt": "...", "type": "report", "rubric": [{"id":"r1","label":"States the affected account","keywords":["finance.lead"],"points":5}], "points": 20, "hint": "...", "explanation": "model answer"}
  ],
  "feedback": {"pass": "...", "retry": "..."},
  "further": [{"path": "path-slug", "label": "..."}]
}
```
`answer`, `accept`, `rubric` and `explanation` are never sent to the browser before submission.
Text answers are matched case-insensitively after trimming.
Report tasks are scored by keyword coverage only, and the UI says so.
Synthetic data only: RFC 5737 / RFC 3849 addresses, `example.com|org|net` or `.example` domains, invented people.
