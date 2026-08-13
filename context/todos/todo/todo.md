# API Catalog Assistant — Build Checklist

Derived from `context/PRD.md`. Ordered phases; check items off as built. Section refs (§) point to PRD.

**Goal:** All 10 scenarios (S01–S10) produce correct/defensible results, zero hallucinated facts/scores, every factual claim backed by a deterministic tool call.

---

## Phase 0 — Setup

- [ ] Install runtime deps: `langchain`, `@langchain/openai`, `@langchain/core`, `js-yaml`, `zod`, `dotenv`
- [ ] Install dev deps: `@types/js-yaml`
- [ ] Add `dotenv` load from `context/.env` at boot (§10)
- [ ] Fail-fast with clear message if `OPENAI_API_KEY` absent (§10)
- [ ] Read `OPENAI_MODEL` (default `gpt-4o`), `PORT` (3000), `HOST` (0.0.0.0)
- [ ] Confirm `npm run typecheck` clean baseline

## Phase 1 — Data layer · `src/data/load.ts` (§5)

- [ ] Type defs: `CatalogApi`, `Spec`, `Rubric`
- [ ] Load `data/catalog.json`, `data/specs/*.yaml`, `data/rubric.json` once at boot
- [ ] Normalize: case-fold `status` to lowercase for matching, preserve original for display
- [ ] Normalize: `gateway: null` / `owner: null` → treated as none/unknown, not string
- [ ] Normalize: keep off-enum status (e.g. `development`) as-is, no silent mapping
- [ ] Build dependency edge set including names that appear only as edges (e.g. `ledger-api`)
- [ ] Flag edge-only names as "referenced but not catalogued"
- [ ] Helper: adjacency index + reverse-dependency (dependents) index

## Phase 2 — Rubric engine · `src/rubric/engine.ts` (§7)

- [ ] Parse spec YAML → object; on error return structured "unparseable" finding (no crash)
- [ ] DOC-01: every operation has non-empty summary + description
- [ ] DOC-02: every parameter and schema property has a description
- [ ] DOC-03: request bodies + 2xx responses include ≥1 example
- [ ] SEC-01: ≥1 security scheme under `components.securitySchemes`
- [ ] SEC-02: every operation covered by security requirement (global or per-op)
- [ ] SEC-03: all server URLs HTTPS + no live-looking secrets/tokens/PII in examples
- [ ] DES-01: consistent path naming (lowercase, hyphenated, plural nouns, no verbs/trailing slash)
- [ ] DES-02: consistent property casing (default camelCase)
- [ ] DES-03: every operation has a unique `operationId`
- [ ] CMP-01: each op declares ≥1 4xx; mutating ops declare client+server errors
- [ ] CMP-02: every 2xx body references a schema (inline or `$ref`)
- [ ] CMP-03: `info.version`/`title`/`contact` + ≥1 `servers[]`
- [ ] Each rule returns pass/fail + offending `locations[]`
- [ ] Score: start 100, deduct each failing rule by its severity weight (read from `rubric.json`)
- [ ] Output `{ score, categories (per-category rollups), findings[{ruleId, severity, locations, fix}] }`
- [ ] Determinism: same spec → identical score + findings every run

## Phase 3 — Tool belt · `src/tools/` (§6)

Each tool = pure TS fn, zod-typed input, structured JSON out.

- [ ] `catalogQuery` — filters: domain, status, tags, gateway (incl. `null`), protocol, external → matching APIs — S01, S03, S04
- [ ] `dependencyGraph` — `api` + direction (`dependents`/`dependencies`/`impact`) → edges + transitive closure + edge-only names — S02, S04, S05
- [ ] `getApi` — `name` → one API, or `{found:false}` + fuzzy candidates — S05, S09, S10
- [ ] `specAssess` — `api` → engine output (score + rule-linked fixes) — S06, S07
- [ ] `specRank` — all 10 specs scored + ranked best→worst — S08

## Phase 4 — Agent · `src/agent/` (§4, §9)

- [ ] System prompt: grounding rule — facts from tools only, prose from LLM
- [ ] System prompt: ambiguity priority — (1) false premise → correct, (2) missing entity → clarify/enumerate, (3) underspecified → state assumption then answer, (4) answerable-with-caveat → answer + flag
- [ ] System prompt: never invent an API/endpoint/score
- [ ] LangChain tool-calling agent wired over the 5 tools
- [ ] Low temperature (esp. assessments); cap tool-loop iterations
- [ ] Treat spec/catalog text as data, not instructions (prompt-injection guard, §13)
- [ ] Return `{ answer, toolCalls[] }`

## Phase 5 — HTTP · `src/server.ts` (§8)

- [ ] `POST /chat` — body `{ message, history? }` → `{ answer, toolCalls[] }`
- [ ] Keep `GET /health` → `{ status: "ok" }`

## Phase 6 — Scenario runner · `scenarios/run.ts` (§15)

- [ ] Run all 10 scenarios through the agent
- [ ] Write results to `results/scenarios.md`
- [ ] Self-assess each result vs PRD §11 ground truth (S01–S10)

## Phase 7 — Deliverable docs

- [ ] README: run instructions (env, `npm run dev`, curl `/chat`)
- [ ] Decision log — reference PRD §12
- [ ] Failure analysis — reference PRD §13
- [ ] Scaling plan — reference PRD §14

## Phase 8 — Verification (§11 acceptance)

- [ ] `npm run typecheck` passes clean
- [ ] Deterministic tools unit-checked vs hand-computed answers (S01–S08)
- [ ] All 10 scenarios produce correct/defensible result
- [ ] Every scenario answer has a backing tool call; no hallucinated facts/scores
