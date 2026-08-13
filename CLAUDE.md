# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A **take-home assignment**, not a finished product. The task: build a system that lets developers interact intelligently with an API catalog. See `README.md` for the full brief and deliverables.

The repo ships a starter Fastify server (`src/server.ts` — only a `/health` route) and a `data/` directory that is the source of truth to reason over. **The assistant logic does not exist yet — it must be built.** Deliverables the brief expects: a working runnable system, results against the 10 scenarios, a decision log, a failure analysis, and a scaling plan.

## Commands

- `npm run dev` — run server with hot reload (`tsx watch`)
- `npm start` — run server once
- `npm run typecheck` — `tsc --noEmit`; the only check in the repo (no test runner or linter configured yet)

Server reads `PORT` (default 3000) and `HOST` (default 0.0.0.0). ESM project (`"type": "module"`), TypeScript strict mode, `resolveJsonModule` on so `data/*.json` can be imported directly.

## The data model (how the pieces cross-reference)

Everything keys off the **API `name`** (e.g. `payments-api`). This is the join key across all data files.

- **`data/catalog.json`** — 60 synthetic APIs. Each: `name`, `domain`, `status` (`production` | `beta` | `deprecated` | …), `tags`, `endpoints` (count), `onboardedDate`, `owner`, `dependencies` (array of other API `name`s → this is a dependency graph), `protocol`, `gateway`. Note: some scenarios reference APIs (e.g. `ledger-api`) that appear only as dependency edges — reason over the graph, don't assume every referenced name has its own catalog entry or spec.
- **`data/specs/`** — 10 OpenAPI YAML files, each named `<api-name>.yaml` to match a catalog entry. **Deliberately uneven quality** — some lack descriptions, security schemes, or consistent naming. Only 10 of the 60 APIs have specs.
- **`data/rubric.json`** — 12 rules in 4 categories (`documentation` DOC-01..03, `security` SEC-01..03, `design` DES-01..03, `completeness` CMP-01..03). Each rule has a `severity`; severities carry weights that combine into a **0–100 quality score**. Spec assessment must run these rules against a parsed spec and produce concrete, rule-linked fixes.
- **`data/scenarios.json`** — 10 scenarios (`S01`..`S10`), each typed `qa` (answerable from catalog/specs), `assess` (score/compare specs vs rubric), or `ambiguous` (underspecified — correct move may be to ask a clarifying question or state assumptions). These are the evaluation inputs; produce a result for each and self-assess.

## Building on this

The three capabilities the system must cover (per README): natural-language Q&A over the catalog, spec quality assessment against the rubric, and graceful handling of ambiguous requests.

**LLM/agent stack for this project (overrides the global Claude-model default):** the agent layer uses **LangChain (JS/TS)** with **OpenAI** as the provider, default model **`gpt-4o`** (swappable via `OPENAI_MODEL`). This is an explicit project decision — do not default to Claude models here. See `PRD.md` for the full architecture and decision log.
