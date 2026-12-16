---
type: docs
audience: internal
area: docs
text: Docs reorganised into rules, context, status, decision notes, coding rules and per-PR changelog entries.
---

## Changes
- Rules file, now `AGENTS.md` (renamed): before, it mixed rules, status and commands that didn't exist. After: rules and pointers only
  (Read First, source of truth, standard flow, guardrails), plus commands checked against `package.json`.
- `architecture.md` → the context doc: the built system (boundary, request flow, repo map, interfaces, runtime)
  is now separate from the target design, which is marked not built.
- `project-status.md` → the status doc: dated status entries, feature states, backlog, Phase 1 acceptance criteria,
  open questions, known bugs, doc/code mismatches.
- New: `CODING_RULES.md` (4 lessons from review findings), `docs/decisions/` (template plus a retroactive Step 2 note),
  `.changelog/` (this format; `changelog.md` is frozen as history).

## Who is affected
Anyone working in the repo, including AI coding agents. There's no runtime change.

## Migration
None. New changes add `.changelog/YYYY-MM-DD-<slug>.md` instead of editing `changelog.md`.

## Testing
Docs only; no application code changed. `npm run test` (205/205) and `npx tsc --noEmit` passed on 2026-12-17.
Every claim in the docs was checked against the code by a separate review pass.
