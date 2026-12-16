# AEGIS: rules for contributors and coding agents

AEGIS (Advanced Medical AI System with Explainable Decision-Making) rebuilds a client-side Google AI Studio
prototype as a server-side clinical copilot. It is a clinician-supervised documentation aid with grounded,
explainable output. This file holds rules and pointers only. Status lives in `project-status.md`.

## Read First (before any non-trivial task)
1. `architecture.md`: the context doc (system boundary, request flow, repo map, interfaces, how to run).
2. `project-status.md`: the status doc (what's done, next, blocked, open questions, known bugs).
3. `CODING_RULES.md`: lessons from real bugs.
4. The decision note in `docs/decisions/` for the issue you're touching, if one exists.

No shared or mirrored docs: this repo doesn't mirror contracts from another repo.

## Source of truth
- **Active direction:** Phase 1, Option A (hosted models via OpenRouter + RAG), from `project-spec.md` §4.
- **Requirements:** `project-spec.md` (PRD + EDD). **Subsystem specs:** `docs/features/*.md`. These are target
  designs: many parts are not built yet. `project-status.md` says which parts are.
- **Background only:** the legacy AI Studio prototype (not in this repo) and the `[1.0.0]`/`[2.1.0]` entries in `changelog.md`.
- When docs and code disagree, **surface the mismatch** (tell the owner and record it in the decision note or
  under Open questions in `project-status.md`). Don't silently fix either side.

## Standard flow (every non-trivial change)
1. **Brainstorm:** clarify intent; check `project-status.md` and the related decision notes.
2. **Update docs:** write or update `docs/decisions/<issue>-<slug>-decisions.md` before coding (template: `docs/decisions/_template.md`).
3. **Tests first:** write them from the requirements and acceptance criteria, not from the implementation.
4. **Implement:** one scoped change at a time, within the agreed files.
5. **Update** `architecture.md` and `project-status.md` if behaviour, structure or status changed.
6. **Changelog:** add `.changelog/YYYY-MM-DD-<slug>.md` (template: `.changelog/template.md`): what changed,
   who is affected, any migration needed.

Skip steps only for trivial changes (typo, config tweak). When in doubt, don't skip.

## Working rules
- Work from the repo docs, not from conversational memory. Keep changes small.
- Don't mix refactoring with feature work. Don't touch files outside the task unless needed to keep the build green.
- Record assumptions in the decision note instead of hiding them.
- Branches: `feat/<issue>-<name>` or `fix/<issue>-<name>`, where `<issue>` is a GitHub issue number on
  `Pranshu0204/Aegis2`. PRs go into `main`. **Never commit directly to `main`.**
- After any real bug (found in review, a hand test or production), add a `CODING_RULES.md` entry.

## Do not
- Invent requirements when docs exist, or silently change architecture or interfaces.
- Treat passing tests as proof of correctness, or weaken tests to make code pass.
- Expand scope without flagging it.

## Clinical and security guardrails (non-negotiable)
- **Zero client-side secrets:** API keys live only in the server env (`.env`, never `VITE_*`). All model calls go through the gateway.
- **Grounding mandate:** every clinical claim must be grounded: today as a verbatim `source_quote` from the input,
  and later against retrieved guidelines or ontologies (UMLS/SNOMED) once retrieval (Node 2) exists.
  Never let the model fill in values that aren't in the source.
- **Deterministic safety first:** red-flag screens and urgency floors are server code that the model cannot
  override, and they must survive AI outages.
- **No PHI persistence:** never write patient text to disk, a database or logs until BAAs and consent workflows
  exist. Logs carry metadata only (module, model, latency, status, error *name*), never request bodies or provider error messages.
- **No SHAP on LLM text:** explanations come from native chain-of-thought traces and citation mapping.
- **Accessibility floor (for the future UI):** full keyboard navigation, screen-reader labels, 44px touch targets, and severity shown with colour plus an icon.
- Clinical thresholds (`services/redFlags.ts`) need clinician sign-off before any real use. Don't change them without a decision note.

## Commands (verified against `package.json`)
| Task | Command |
|---|---|
| Gateway dev server (watch) | `npm run dev:server` |
| Gateway, no watch | `npm run start:server` |
| Tests (Vitest) | `npm run test` |
| Type check / lint (same thing: `tsc --noEmit`) | `npm run lint` or `npx tsc --noEmit` |

Not yet available: no client app, so no `npm run dev`; no `test:medical-reasoning` script; no Cloudflare Worker
(`security/` is empty and `wrangler` isn't installed).
