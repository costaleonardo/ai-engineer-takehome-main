# PRD — API Catalog Assistant

**Status:** Draft for build · **Owner:** Leonardo Costa · **Date:** 2026-08-12

---

## 1. Overview & Goals

Developers at a company with a large internal API landscape can't hold the whole
catalog in their heads. They ask questions like *"which payment APIs are
production-ready?"*, *"what breaks if I take down the ledger?"*, or *"is this
spec any good?"* — and today they answer these by grepping JSON and eyeballing
YAML.

This system is a **catalog assistant**: a natural-language interface over an API
catalog, its dependency graph, and its OpenAPI specs. It exposes three
capabilities:

1. **Natural-language Q&A** over the catalog (filters, dependency reasoning,
   feature composition).
2. **Spec quality assessment** — score an OpenAPI spec against a 12-rule rubric
   and return concrete, rule-linked fixes.
3. **Graceful handling of ambiguous/underspecified requests** — ask, assume, or
   correct a false premise rather than guessing.

**Primary user:** an engineer integrating with or operating these APIs.

**Success = ** all 10 evaluation scenarios (`data/scenarios.json`) produce a
correct or defensibly-reasoned result, with **zero hallucinated facts or
scores** — every factual claim is backed by a deterministic tool call.

---

## 2. Non-Goals

- No authentication, authorization, or multi-tenancy.
- No persistence / database — data loads in-memory from `data/` at boot.
- No web UI — HTTP API + a scenario-runner script only.
- No write-back to the catalog or specs (read-only assistant).
- Synthetic data only; no live catalog integration.

---

## 3. Stack

| Layer | Choice | Notes |
|---|---|---|
| HTTP | **Fastify 5** | Already in repo; extend with `POST /chat`. |
| Agent | **LangChain (JS/TS)** | Tool-calling agent over a deterministic tool belt. |
| LLM | **OpenAI `gpt-4o`** | Env-swappable via `OPENAI_MODEL`. |
| Spec parsing | **js-yaml** | OpenAPI YAML → object. |
| Tool schemas | **zod** | Typed tool inputs. |
| Language | **TypeScript (strict, ESM)** | Matches repo config. |

---

## 4. Architecture

```
Client ──POST /chat──> Fastify route ──> LangChain agent (gpt-4o, tool-calling)
                                              │
                          selects + calls deterministic tools
                                              │
                          ┌───────────────────┼───────────────────┐
                     catalogQuery      dependencyGraph      specAssess / specRank
                          │                   │                    │
                          └──────── in-memory data layer ──────────┘
                              catalog.json · specs/*.yaml · rubric.json
                                 (loaded + NORMALIZED once at boot)
```

**Request flow:** client sends a message → agent reasons → agent calls one or
more tools → tools return **structured JSON** (facts, findings, scores) → agent
narrates a grounded answer. Facts come from tools, prose comes from the LLM.

**Why this split:** the LLM is good at intent and language, bad at exact graph
math and consistent scoring. Deterministic tools own correctness (dependency
edges, filters, rubric weights); the LLM owns understanding and explanation.
This is what guarantees "no hallucinated facts or scores."

---

## 5. Data Model & Normalization

**Catalog** (`data/catalog.json`, 60 APIs). Key = `name`. Fields: `domain`,
`status`, `tags[]`, `endpoints`, `onboardedDate`, `owner`, `dependencies[]`,
`protocol`, `gateway`. `dependencies[]` forms a **directed graph** across API
names.

**Specs** (`data/specs/*.yaml`, 10). Named `<api-name>.yaml`. Only 10 of 60 APIs
have a spec. Deliberately uneven quality.

**Rubric** (`data/rubric.json`, 12 rules / 4 categories, severity-weighted).

The data is **deliberately messy**. The load layer (`src/data/load.ts`)
normalizes once so tools reason cleanly:

| Reality in data | Normalization |
|---|---|
| `status: "Production"` vs `"production"` | Case-fold status to lowercase for matching. Preserve original for display. |
| `gateway: null`, `owner: null` | Treated as "none/unknown", not a string. Powers the not-behind-a-gateway query. |
| `status: "development"` beyond the documented enum | Kept as-is; not silently mapped. |
| Names appearing only as dependency edges | Graph tools operate on the edge set, not just catalog entries; a referenced name with no entry is reported as "referenced but not catalogued". |

---

## 6. Tool Belt

Each tool is a pure TypeScript function with a zod-typed input, returning
structured JSON. The agent chooses among them.

| Tool | Input | Returns | Scenarios |
|---|---|---|---|
| `catalogQuery` | filters: domain, status, tags, gateway (incl. `null`), protocol, external | matching APIs | S01, S03, S04 |
| `dependencyGraph` | `api`, direction (`dependents` / `dependencies` / `impact`) | edges + transitive closure + edge-only names | S02, S04, S05 |
| `getApi` | `name` | one API, or `{found:false}` + fuzzy candidates | S05, S09, S10 |
| `specAssess` | `api` | 0–100 score, per-rule findings, concrete fixes | S06, S07 |
| `specRank` | — | all 10 specs scored + ranked best→worst | S08 |

`specAssess` and `specRank` share one rubric engine (§7).

---

## 7. Rubric Scoring Engine

`src/rubric/engine.ts` parses a spec (YAML → object) and runs all 12 rules as
pure pass/fail checks that also return offending locations. Rules:

- **Documentation** — DOC-01 operations have summary+description · DOC-02
  params/props described · DOC-03 request/2xx examples.
- **Security** — SEC-01 securitySchemes defined · SEC-02 every op covered by a
  security requirement · SEC-03 HTTPS servers + no live-looking secrets/PII.
- **Design** — DES-01 consistent path naming · DES-02 consistent property
  casing · DES-03 unique operationIds.
- **Completeness** — CMP-01 4xx / error responses declared · CMP-02 2xx bodies
  reference a schema · CMP-03 info.version/title/contact + servers[].

**Score:** start at 100; each failing rule deducts by its severity weight
(high > medium > low, weights read from `rubric.json`). Output = overall score,
per-category rollups, and a findings list where each finding is
`{ruleId, severity, locations[], fix}` — so the agent can hand the user a
concrete to-do list, not vague advice.

Determinism requirement: the same spec always yields the same score and
findings, independent of the LLM.

---

## 8. API Surface

**`POST /chat`**
```jsonc
// request
{ "message": "Which payment APIs are production-ready?",
  "history": [ /* optional prior turns */ ] }

// response
{ "answer": "…grounded natural-language answer…",
  "toolCalls": [ { "tool": "catalogQuery", "input": {…}, "output": {…} } ] }
```
`toolCalls` is returned for transparency/debugging — it shows the facts the
answer stands on.

**`GET /health`** — unchanged (`{ status: "ok" }`).

---

## 9. Ambiguity Handling Policy

The agent follows a priority order, encoded in the system prompt:

1. **False premise → correct it.** If the request assumes something untrue, say
   so and offer the real picture. *(S10: `search-api` has no `checkout`
   endpoint — that lives in orders/payments; also no spec is published for it.)*
2. **Missing/ambiguous entity → clarify or enumerate candidates.** *(S09: there
   is no `billing-api`; three APIs are tagged `billing` — `invoicing-api`,
   `subscriptions-api`, `dunning-api` — and none has a published spec, so "is it
   good?" as a quality question can't be scored. Ask which one, and note the
   spec gap.)*
3. **Underspecified but reasonably inferable → state the assumption, then
   answer.** *(S05: "SMS when order ships" → assume `orders-api` +
   `shipping-api`/`tracking-api` + `sms-api`/`notifications-api`; name the
   assumption.)*
4. **Answerable with a caveat → answer and flag the caveat.** *(S03: no
   externally-tagged API has a null gateway — all external APIs are gatewayed;
   report "none match" plus the null-gateway internal APIs as a related
   finding.)*

Never invent an API, endpoint, or score to satisfy a malformed request.

---

## 10. Configuration

| Env var | Default | Purpose |
|---|---|---|
| `OPENAI_API_KEY` | — (required) | OpenAI auth. |
| `OPENAI_MODEL` | `gpt-4o` | Model override. |
| `PORT` | `3000` | Fastify port. |
| `HOST` | `0.0.0.0` | Fastify host. |

Loaded via `dotenv`. Absent `OPENAI_API_KEY` fails fast with a clear message.

---

## 11. Scenario Expectations & Acceptance Criteria

Ground-truth answers computed directly from the data (used to self-assess):

| ID | Type | Expected behavior (verified against data) |
|---|---|---|
| S01 | qa | Payments-domain + status=production (case-folded): `payments-api`, `payouts-api`, `ledger-api`, `fx-rates-api`. |
| S02 | qa | Direct dependents of `ledger-api`: payments, payouts, refunds, invoicing, loyalty-rewards, points, gift-cards. Report as blast radius. |
| S03 | qa | No external-tagged API has a null gateway → **none**; flag `analytics-events-api`/`fleet-api` (null gateway, but internal/dev) as related. |
| S04 | qa | Deprecated APIs still depended on by non-deprecated APIs (graph cross-check). |
| S05 | qa | Compose: orders + shipping/tracking + sms/notifications; state the assumption. |
| S06 | assess | `specAssess(inventory-api)` → score + rule-linked fixes. |
| S07 | assess | `specAssess(shipping-api)` → SEC-01..03 findings specifically. |
| S08 | assess | `specRank()` → all 10 specs best→worst with scores. |
| S09 | ambiguous | No `billing-api`; 3 billing-tagged APIs, none with a spec → clarify + note spec gap. |
| S10 | ambiguous | Correct premise: `search-api` has no checkout endpoint and no published spec. |

**Acceptance criteria**
- All 10 scenarios produce a correct/defensible result (see table).
- Deterministic tools verified against hand-computed answers, independent of the
  LLM.
- `npm run typecheck` passes clean.
- No factual claim in any answer lacks a backing tool call.

---

## 12. Decision Log

| Decision | Chosen | Alternatives considered | Why |
|---|---|---|---|
| Reasoning strategy | **Deterministic tools + LLM orchestration** | Feed raw data to LLM and let it reason freeform | Guarantees correct dependency math and consistent rubric scores; messy data handled in code, not prompt. |
| Interface | **Single `POST /chat` agent endpoint** + scenario runner | Multiple typed endpoints (`/query`, `/assess`); CLI-only | Matches the "intelligent interaction" brief with least surface; agent routes to the right tool. |
| LLM provider | **OpenAI `gpt-4o`** | Claude (repo default) | Explicit user requirement; kept env-swappable. |
| Agent framework | **LangChain** | Bare OpenAI tool-calling loop | Explicit user requirement; standard tool-calling ergonomics. |
| Data store | **In-memory, load at boot** | SQLite/embeddings index | 60 APIs / 10 specs fit trivially in memory; indexing deferred to the scaling plan. |
| Rubric | **Deterministic engine, shared by assess+rank** | Ask LLM to grade specs | Reproducible scores; same spec → same result every run. |

---

## 13. Failure Analysis

| Failure mode | Cause | Mitigation |
|---|---|---|
| Wrong tool / no tool selected | LLM misreads intent | Tight tool descriptions + system prompt; `toolCalls` in response exposes it; deterministic tools are unit-tested so a right call is always right. |
| Spec YAML fails to parse | Malformed/edge-case OpenAPI | `specAssess` catches parse errors and returns a structured "unparseable" finding rather than crashing. |
| Rubric ambiguity (e.g. "consistent casing") | Rules are judgment calls | Encode explicit, documented heuristics; findings cite exact locations so a human can verify. |
| Hallucinated API/endpoint | LLM fills gaps | Policy: never invent; `getApi` returns `{found:false}` + candidates; ambiguity policy (§9) forces clarify/correct. |
| Cost & latency | Multi-step tool loops on `gpt-4o` | Cap tool iterations; small structured tool outputs; model configurable to a cheaper tier. |
| Prompt injection via spec/catalog content | Untrusted text enters context | Treat spec/catalog text as data, not instructions; tools return typed fields, not free instructions to the model. |
| Non-determinism in phrasing | LLM temperature | Facts are deterministic (tools); only wording varies. Low temperature for assessments. |

---

## 14. Scaling Plan (thousands of APIs, hundreds of specs)

1. **Move data off in-memory-JSON** into an indexed store (SQLite/Postgres);
   index by name, domain, status, tags, gateway.
2. **Retrieval over freeform scan** — embed catalog entries + spec chunks;
   `catalogQuery`/lookup become vector + structured hybrid search so the agent
   never loads the whole catalog into context.
3. **Precompute + cache** the dependency graph (adjacency + transitive closure)
   and rubric scores; recompute on catalog/spec change, not per request.
4. **Batch/async assessment** — score hundreds of specs offline on a schedule;
   `specRank` reads cached scores instead of assessing on demand.
5. **Tool pagination + result caps** — every list tool paginates; the agent
   requests more only when needed.
6. **Observability & cost controls** — per-request tool-call/token budgets,
   tracing, and a cheaper model tier for high-volume Q&A with `gpt-4o` reserved
   for assessment.

---

## 15. Deliverables Mapping (per README)

| README deliverable | Where it lives |
|---|---|
| Working runnable system | `src/` + `npm run dev`, README run instructions. |
| Results against 10 scenarios | `scenarios/run.ts` → `results/scenarios.md`. |
| Decision log | §12 (this doc). |
| Failure analysis | §13. |
| Scaling plan | §14. |
