# AEGIS

AEGIS is a TypeScript/Express backend prototype for a clinical copilot. Intake and Triage have API implementations; Discharge, Caregiver, Chatbot and Voice return `501 NOT_IMPLEMENTED`. This repository does not yet contain the reference React app, guideline retrieval, a feedback UI, an edge worker or a staging deployment.

The Phase 1 foundation adds reproducible checks, configurable model roles, a public model-catalog check and an opt-in inference smoke test. These are software checks, not evidence of clinical accuracy, HIPAA compliance or production readiness. See [the Phase 1 baseline](docs/phase-1-baseline.md) for scope and outstanding work, and [project status](project-status.md) for verification results.

## Local setup

Use Node.js 22 from `.nvmrc`; `package.json` permits Node.js 20 or later.

```sh
nvm use
npm ci
cp .env.example .env
openssl rand -hex 32
```

Put the generated value in `GATEWAY_AUTH_TOKEN` in your local `.env`. The token must contain at least 32 characters. `.env` is ignored by Git. Keep both the gateway token and the provider key on the server; never put them in a frontend bundle or commit them.

The example already contains valid model-ID defaults. Remove a model override to use its default; an explicitly blank model ID is invalid. `OPENROUTER_API_KEY` may remain blank for local failure-path checks. Add a provider key only when inference requests are intended and authorized.

```sh
npm run dev:server
```

The default address is `http://127.0.0.1:8787`. `npm run start:server` starts without watch mode. `HOST`, `PORT` and `SITE_URL` are documented in `.env.example`.

```sh
curl http://127.0.0.1:8787/health
```

`GET /health` is a liveness check only: `{ "status": "ok" }` does not verify credentials, model access or clinical readiness.

Module requests use `POST /api/v1/<module>` with an `Authorization: Bearer <GATEWAY_AUTH_TOKEN>` header and JSON such as:

```json
{ "input": "Pt reports chest pain for 2 days.", "language": "English" }
```

Use software-test fixtures during development. With no provider key, Intake and Triage return `503 PROVIDER_NOT_CONFIGURED`; Triage includes its deterministic red-flag screen in the `degraded` block. This screen still needs clinical review. The four unimplemented modules return `501` for otherwise valid requests. Authentication and request validation run before module execution.

## Checks

| Command | Purpose | External inference |
| --- | --- | --- |
| `npm ci` | Install the locked dependency set; registry access may be needed | None |
| `npm run lint` | Type-check with `tsc --noEmit` | None |
| `npm test` | Run unit and API tests with mocked providers | None |
| `npm run check:models` | Check configured IDs against the public OpenRouter catalog | None; public metadata GET only |
| `npm run test:live` | Opt-in model and Intake/Triage contract smoke test | Paid requests when explicitly enabled |

The GitHub Actions workflow runs `npm ci`, `npm run lint` and `npm test` on Node.js 22 with read-only repository permissions. It does not run catalog or paid inference checks. Hosted results for each pushed commit are available in [GitHub Actions](https://github.com/Pranshu0204/Aegis2/actions).

## Model configuration

All model selection and fallback paths use the same server-side role map:

| Environment variable | Provisional default |
| --- | --- |
| `OPENROUTER_MODEL_REASONING` | `deepseek/deepseek-r1-0528` |
| `OPENROUTER_MODEL_FALLBACK` | `google/gemini-3-flash-preview` |
| `OPENROUTER_MODEL_MULTILINGUAL` | `google/gemini-3-flash-preview` |
| `OPENROUTER_MODEL_MULTIMODAL` | `google/gemini-3-flash-preview` |

Roles may share a model. The catalog checker verifies listing and metadata needed by the current text chat-completion client: text input/output, `max_tokens`, and chat-completion endpoint compatibility when the catalog declares endpoints. It needs no key, sends no prompt and is not part of gateway startup or request handling. A passing result does not establish account access, working inference, multilingual quality, image/audio support in this application or clinical suitability. The current live smoke covers English text only.

## Opt-in live smoke

This check has **not been executed**: provider credentials and permission for paid requests are pending. Once those are provided, the operator can set `OPENROUTER_API_KEY` in the ignored local `.env` and explicitly enable the check:

```sh
AEGIS_RUN_LIVE_TESTS=1 AEGIS_LIVE_MAX_REQUESTS=8 npm run test:live
```

Both the opt-in flag and a key are required. `AEGIS_LIVE_MAX_REQUESTS` must be an integer from 1 to 12. Eight is a suggested attempt allowance: with the defaults, two distinct model probes, Intake and Triage require five SDK attempts if none fails. Fallbacks consume additional attempts. The cap counts SDK chat-completion attempts, including fallbacks; it is not a dollar limit or a guarantee that the suite will complete.

The script uses fixed software-test text, checks response contracts and Triage's existing deterministic urgency floor, and prints metadata rather than prompt/output bodies. It does not validate clinical decisions, other modules, languages, media or voice. Never substitute patient data into this smoke test.

## Project documents

- [Phase 1 baseline and provisional parity matrix](docs/phase-1-baseline.md)
- [Current status and pending verification](project-status.md)
- [Product requirements and engineering scope](project-spec.md)
- [Implemented and target architecture](architecture.md)
- [Changelog](changelog.md)

The feature documents under `docs/features/` describe proposed systems; their diagrams and targets should not be read as implemented capabilities.
