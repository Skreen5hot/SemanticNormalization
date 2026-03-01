# Architecture Decision Records

<!--
  Log decisions here so they survive between AI sessions.
  An AI agent has no memory of yesterday. This file IS its memory.

  Format: Date | Decision | Context | Consequences
-->

## ADR-001: Use JSON-LD Deterministic Service Template

**Date:** [TODAY]

**Decision:** Adopt the JSON-LD Deterministic Service Template as the base architecture.

**Context:** We need a service that produces deterministic, reproducible transformations on structured data. The template provides a pure kernel with spec tests, layered boundaries (kernel/composition/adapters), and zero runtime dependencies.

**Consequences:**
- All transformation logic lives in `src/kernel/transform.ts` as pure functions
- Kernel MUST NOT perform I/O, reference time, randomness, or environment state
- Infrastructure (HTTP, persistence, scheduling) lives in `src/adapters/`
- Spec tests (determinism, no-network, snapshot, purity) MUST pass before any merge

---

## ADR-002: SNP Operates Below the Semantic Boundary — JSON-LD Canonical Representation Does Not Apply

**Date:** 2026-03-01

**Decision:** Architecture Principle 5 (JSON-LD as canonical representation) applies to the semantic boundary and above. SNP operates below that boundary and uses a string-in/string-out contract with `manifest` + `diagnostics` for provenance instead of JSON-LD framing.

**Context:** The template assumes services produce semantic output that participates in the knowledge graph (e.g., SAS produces `viz:DatasetSchema` JSON-LD, Fandaws produces concept graphs). SNP produces a cleaned string and a structured manifest. Its output is pre-semantic — it feeds BIBSS, which feeds SAS, which is where JSON-LD begins. Requiring JSON-LD at the SNP layer would mean wrapping a raw CSV string in a JSON-LD envelope for no consumer, violating a deeper principle: don't add structure that no downstream service consumes.

**Alternatives considered:**
- Wrap `cleaned` string in JSON-LD `@graph` envelope → rejected. No consumer expects or parses this. BIBSS accepts raw `string` via `infer()`.
- Emit manifest as JSON-LD provenance (`prov:wasGeneratedBy`) → rejected at this layer. JSON-LD provenance becomes appropriate when the manifest is consumed by SAS and woven into `viz:DatasetSchema` via `viz:wasNormalized` and `viz:wasPercentage`.

**Consequences:**
- Kernel signature: `normalize(input: string, config?: Partial<SnpConfig>) → SnpResult`
- Output type: `{ cleaned: string, manifest: ManifestEntry[], format: "csv" | "json", diagnostics: Diagnostic[] }` — not JSON-LD
- Template's `TransformOutput`, `TransformError`, `Provenance`, and `UncertaintyAnnotation` types are replaced by SNP-specific types
- Template's `@context` input validation is removed — SNP accepts raw CSV/JSON strings
- Template's `canonicalize.ts` (deterministic JSON serialization with sorted keys) remains available but is not used for SNP output — `JSON.stringify()` compact output is the contract for JSON format preservation
- Manifest entries use plain TypeScript discriminated unions, not JSON-LD `@type` annotations
- Principles 1–4 and 6 (edge-canonical, no infrastructure, determinism, separation of concerns, offline-first) apply fully and without modification

---

## ADR-003: Edge-Canonical Module Export as Primary Consumer Path

**Date:** 2026-03-01

**Decision:** The primary deliverable of `@fnsr/snp` is a browser-embeddable ES module export. The CLI is a development convenience. HTTP adapter is out of scope. Composition (Phase 7) belongs in ECVE's codebase, not SNP's.

**Context:** The FNSR dependency chain is `SNP → BIBSS → SAS → ECVE`. In the browser, ECVE's orchestration layer imports `normalize()` directly as an ES module and calls it — no HTTP, no IPC, no message bus. Just function calls in the same JS context. SNP is a leaf dependency; it should not know about BIBSS or SAS. The "adapter" for the primary consumer is a bare `export`.

**Alternatives considered:**
- HTTP adapter wrapping `normalize()` → rejected. No non-JS consumer exists on the horizon. Server-side Node consumers import the ES module directly.
- Composition layer (`NormalizationConcept`, `CleanAndInferSynchronization`) in SNP repo → rejected. The three-line orchestration chain belongs in ECVE or a shared FNSR orchestration package, not in a leaf dependency.

**Consequences:**
- `src/adapters/module.ts` is the package entrypoint — re-exports `normalize` and all public types
- `package.json` `exports` field points to `dist/adapters/module.js`
- CLI moved from `src/kernel/index.ts` to `src/adapters/cli.ts` — kernel contains only pure computation
- Phase 7 (Composition Layer) marked as out of scope for SNP
- Phase 8 simplified to: npm publish, CI gate, README

---

<!--
  Add new decisions below. Use the format:

  ## ADR-NNN: [Decision Title]

  **Date:** YYYY-MM-DD

  **Decision:** One sentence stating the choice.

  **Context:** Why this decision was needed. What alternatives were considered.

  **Consequences:** What follows from this decision. What is now easier or harder.
-->
