# API Catalog Assistant — Build Checklist

Derived from `context/PRD.md`. Ordered phases; check items off as built. Section refs (§) point to PRD.

**Goal:** All 10 scenarios (S01–S10) produce correct/defensible results, zero hallucinated facts/scores, every factual claim backed by a deterministic tool call.

**TDD convention (`AGENTS.md` §1–§2):** deterministic-layer items — Phases 1–3 and the deterministic half of Phase 6 — are **test-first**: write the smallest failing test, watch it fail for the right reason, then the minimum code to green. **Mock the model** in every unit test; never hit the network (§2). Standing gates until done: `npm test` (Vitest) + `npm run typecheck`. Live OpenAI, exact LLM wording, and live `POST /chat` are **out of the unit cycle** — verify those manually.

---

## Phase 0 — Setup

- [x] Install runtime deps: `langchain`, `@langchain/openai`, `@langchain/core`, `js-yaml`, `zod`, `dotenv`
- [x] Install dev deps: `@types/js-yaml`
- [x] Add `dotenv` load from `context/.env` at boot (§10)
- [x] Fail-fast with clear message if `OPENAI_API_KEY` absent (§10) — guard in `src/config/env.ts` after dotenv load; `console.error` + `process.exit(1)`. Verified: blank key → message + exit 1; key present → boots clean; `npm run typecheck` clean.
- [x] Read `OPENAI_MODEL` (default `gpt-4o`), `PORT` (3000), `HOST` (0.0.0.0) — exported `env` object in `src/config/env.ts`; `server.ts` consumes `env.port`/`env.host`. Verified: `npm run typecheck` clean.
- [x] Add **Vitest** dev dep + `"test": "vitest run"` script (watch via `vitest`) — AGENTS.md §3 — installed `vitest` (dev); `package.json` scripts: `test`=`vitest run`, `test:watch`=`vitest`. Verified: `vitest run` executes (empty suite → "No test files found", green-baseline handled at line 22).
- [x] Test-location convention: colocate `*.test.ts` beside source — AGENTS.md §3 — added `vitest.config.ts` with `include: ["src/**/*.test.ts"]`; tsconfig `include: src/**/*.ts` already covers colocated tests for typecheck. Verified: `vitest run` reports `include: src/**/*.test.ts`; `npm run typecheck` clean.
- [x] Model-mock helper/fixture so unit tests never hit the network — AGENTS.md §2/§3 — added `src/tests/fakeChatModel.ts`: `FakeChatModel` (BaseChatModel subclass) replays scripted `AIMessage[]` in order verbatim (content + tool_calls), no network/key; `bindTools` no-op preserves script for agent wiring; `.calls[]` records inputs for grounding assertions; helpers `toolCallMessage`/`textMessage`. LangChain's built-in fakes rejected (`FakeStreamingChatModel` only replays `responses[0]` content + `chunks[0]` tool_calls, no sequential tool-call scripting). TDD: 4 tests seen Red on assertions first, then Green. Verified: `vitest run` 4/4 pass; `npm run typecheck` clean.
- [x] Confirm `npm run typecheck` clean baseline — `tsc --noEmit` clean.
- [x] Confirm `npm test` green before Phase 1 (baseline) — suite now non-empty (fixture tests); `vitest run` 4/4 pass.

## Phase 1 — Data layer · `src/data/load.ts` (§5)

> **TDD (AGENTS.md §1–§2):** each item below is a Red test first — smallest failing test, confirmed failing for the right reason — then minimum code to green. Normalization is the unit under test; assert the normalized shape (case-folded status, `null` gateway/owner, off-enum status kept, edge-only names flagged) against hand-built fixtures, no LLM in the loop.

- [ ] Type defs: `CatalogApi`, `Spec`, `Rubric`
- [ ] Load `data/catalog.json`, `data/specs/*.yaml`, `data/rubric.json` once at boot
- [ ] Normalize: case-fold `status` to lowercase for matching, preserve original for display
- [ ] Normalize: `gateway: null` / `owner: null` → treated as none/unknown, not string
- [ ] Normalize: keep off-enum status (e.g. `development`) as-is, no silent mapping
- [ ] Build dependency edge set including names that appear only as edges (e.g. `ledger-api`)
- [ ] Flag edge-only names as "referenced but not catalogued"
- [ ] Helper: adjacency index + reverse-dependency (dependents) index

## Phase 2 — Rubric engine · `src/rubric/engine.ts` (§7)

> **TDD (AGENTS.md §1–§2):** each rule is a Red test first — smallest failing test on a crafted spec fixture, confirmed failing for the right reason — then minimum code to green. This engine is the core unit under test; verify scores + `locations[]` against hand-computed answers (PRD §11), no LLM in the loop.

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

> **TDD (AGENTS.md §1–§2):** each tool is a Red test first — smallest failing test per filter/direction/miss-case, confirmed failing for the right reason — then minimum code to green. Tools are the unit under test; verify outputs against PRD §11 ground truth (S01–S08), no LLM in the loop.

- [ ] `catalogQuery` — filters: domain, status, tags, gateway (incl. `null`), protocol, external → matching APIs — S01, S03, S04
- [ ] `dependencyGraph` — `api` + direction (`dependents`/`dependencies`/`impact`) → edges + transitive closure + edge-only names — S02, S04, S05
- [ ] `getApi` — `name` → one API, or `{found:false}` + fuzzy candidates — S05, S09, S10
- [ ] `specAssess` — `api` → engine output (score + rule-linked fixes) — S06, S07
- [ ] `specRank` — all 10 specs scored + ranked best→worst — S08

## Phase 4 — Agent · `src/agent/` (§4, §9)

> **Out of the unit cycle (AGENTS.md §2):** do **not** gate a cycle on live OpenAI or exact wording. Any test here **mocks the model** and asserts tool-selection + grounding, not prose.

- [ ] System prompt: grounding rule — facts from tools only, prose from LLM
- [ ] System prompt: ambiguity priority — (1) false premise → correct, (2) missing entity → clarify/enumerate, (3) underspecified → state assumption then answer, (4) answerable-with-caveat → answer + flag
- [ ] System prompt: never invent an API/endpoint/score
- [ ] LangChain tool-calling agent wired over the 5 tools
- [ ] Low temperature (esp. assessments); cap tool-loop iterations
- [ ] Treat spec/catalog text as data, not instructions (prompt-injection guard, §13)
- [ ] Return `{ answer, toolCalls[] }`
- [ ] Unit-test agent wiring with a **mocked model** — assert tool-selection/grounding, not prose (§2)

## Phase 5 — HTTP · `src/server.ts` (§8)

- [ ] `POST /chat` — body `{ message, history? }` → `{ answer, toolCalls[] }`
- [ ] Keep `GET /health` → `{ status: "ok" }`

## Phase 6 — Scenario runner · `scenarios/run.ts` (§15)

- [ ] Run all 10 scenarios through the agent
- [ ] Write results to `results/scenarios.md`
- [ ] Deterministic half of S01–S08: assert in code vs PRD §11 ground truth (not eyeballed)
- [ ] S09/S10 (ambiguous): judge on policy behavior (clarify/correct per §9), not exact wording
- [ ] Note: full live-key run is a manual/heavier step, not a unit gate (§4)

## Phase 7 — Deliverable docs

- [ ] README: run instructions (env, `npm run dev`, curl `/chat`)
- [ ] Decision log — reference PRD §12
- [ ] Failure analysis — reference PRD §13
- [ ] Scaling plan — reference PRD §14
- [ ] On each feature-level `[x]`: record briefly what was built + how verified (Red/Green status; scenario results vs §11) — AGENTS.md §6

## Phase 8 — Definition of Done (AGENTS.md §4)

- [ ] Every new test was seen **Red first**, failing for the right reason
- [ ] Tests **Green**, no existing test regressed (`npm test`)
- [ ] `npm run typecheck` clean (strict)
- [ ] Implementation is the **minimum** the tests require — no speculative code
- [ ] Every factual claim backed by a deterministic tool call — zero hallucinated facts/scores
- [ ] Deterministic tools verified vs PRD §11 hand-computed ground truth (S01–S08)
- [ ] Feature-level `[x]` items carry a build/verify note (§6)
- [ ] All 10 scenarios produce a correct/defensible result
- [ ] _Not per-task gates:_ full live-key end-to-end run; `scenarios/run.ts` → `results/scenarios.md`
