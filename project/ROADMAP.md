# Roadmap — Semantic Normalization Proxy (SNP) v1.3

<!--
  Authoritative source: project/snp-v1.3.md (SNP v1.3 Technical Specification)
  Template source: docs/ARCHITECTURE.md (6 principles)

  This roadmap translates the SNP v1.3 specification into phased,
  implementable tasks with explicit acceptance criteria and scope boundaries.
-->

---

## Phase 0: Adapt Template Infrastructure to SNP Domain

**Goal:** Rewrite the template's spec tests, CLI entry point, and example fixtures so that they test the SNP contract (`normalize(string) → SnpResult`) instead of the JSON-LD contract (`transform(JsonLdDocument) → TransformOutput`). After Phase 0, the repo is a clean foundation for SNP domain work — all spec tests compile and pass against a stub `normalize()`.

**Status:** Complete (2026-03-01)

**⚠ CLAUDE.md Override:** CLAUDE.md §4 says "MUST NOT modify spec tests." That rule protects against weakening tests to make failing code pass. Phase 0 is not weakening — it is retargeting the three spec guarantees (determinism, no-network, snapshot) from the JSON-LD contract to the SNP contract. The three guarantees are preserved; only the function signature, input type, and comparison method change. Orchestrator has approved this one-time adaptation.

**⚠ Architectural Review:** This phase modifies >3 files. ADR-002 (string-in/string-out contract) approved 2026-03-01. Orchestrator has authorized the multi-file change.

### 0.1 Stub Kernel with SNP Signature

**Status:** Complete | **Priority:** Critical

Replace the identity transform in `src/kernel/transform.ts` with a stub `normalize()` that accepts a string and returns a minimal valid `SnpResult`. The stub performs no cleaning — it returns the input unchanged with empty manifest and diagnostics. This is the SNP equivalent of the template's identity transform.

**Acceptance Criteria:**
- [x] `src/kernel/transform.ts` exports `normalize(input: string, config?: Partial<SnpConfig>): SnpResult`
- [x] SNP types defined in `src/kernel/transform.ts`: `SnpConfig`, `SnpResult`, `ManifestEntry`, `ManifestDetail`, `Diagnostic`
- [x] Stub behavior: `normalize(input)` returns `{ cleaned: input, manifest: [], format: <detected>, diagnostics: [] }`
- [x] Format detection stub: first non-whitespace char `{` or `[` → `"json"`, else `"csv"`
- [x] Template types removed: `JsonLdDocument`, `TransformOutput`, `TransformError`, `Provenance`, `UncertaintyAnnotation`
- [x] Template `transform()` function removed
- [x] `npm run build` passes

### 0.2 Rewrite Spec Tests for SNP Contract

**Status:** Complete | **Priority:** Critical

Rewrite the three spec tests to call `normalize()` with string input and verify the same three guarantees against `SnpResult`.

**Acceptance Criteria:**
- [x] `tests/determinism.test.ts` rewritten:
  - Calls `normalize(csvString)` twice, asserts `cleaned` is identical (string equality)
  - Calls `normalize(jsonString)` twice, asserts `cleaned` is identical
  - Format detection determinism verified (csv and json inputs)
- [x] `tests/no-network.test.ts` rewritten:
  - Stubs `fetch` and `XMLHttpRequest` (same mechanism)
  - Calls `normalize(csvString)` and `normalize(jsonString)`
  - Asserts neither stub was triggered
- [x] `tests/snapshot.test.ts` rewritten:
  - Reads `examples/input.csv` and `examples/expected-output.csv`
  - Calls `normalize(input)` and asserts `result.cleaned === expected`
  - Verifies format detected as `"csv"`
  - No longer uses `stableStringify()`
- [x] All three tests import `normalize` from `../src/kernel/transform.js` (not `transform`)
- [x] All three tests compile and pass with the stub kernel from 0.1
- [x] `npm test` passes — 10/10 tests, 3/3 files

### 0.3 Update Examples and CLI

**Status:** Complete | **Priority:** High

Replace JSON-LD example fixtures with SNP-appropriate examples. Update the CLI entry point.

**Acceptance Criteria:**
- [x] `examples/input.jsonld` removed
- [x] `examples/expected-output.jsonld` removed
- [x] `examples/input.csv` created — representative CSV with formatting artifacts (currency, dates)
- [x] `examples/expected-output.csv` created — identical to input (stub performs no cleaning)
- [ ] `examples/input.json` created — ~~deferred: snapshot test uses CSV; JSON examples added in Phase 1~~
- [ ] `examples/expected-output.json` created — ~~deferred: same~~
- [x] `src/kernel/index.ts` updated: reads input file as string, calls `normalize()`, writes `result.cleaned` to stdout
- [x] CLI no longer uses `stableStringify()` for output — writes the `cleaned` string directly
- [x] `npm test` passes (snapshot test uses the new example files)

### 0.4 Clean Up Template Artifacts

**Status:** Complete | **Priority:** Medium

Remove or archive template-specific code that is unused by the SNP domain.

**Acceptance Criteria:**
- [x] `src/kernel/canonicalize.ts` — removed (no imports from kernel, tests, or scripts)
- [x] `examples/event-normalization/` — removed
- [ ] Template placeholder content removed from `project/SPEC.md` — ~~deferred to Phase 1.1 (SPEC.md does not exist yet as a file; will be created)~~
- [x] `npm run build` passes
- [x] `npm test` passes — 10/10 tests, 3/3 files
- [x] `npm run test:purity` passes — 2 kernel files, no violations

**NOT in scope (Phase 0):**
- Implementing any cleaning logic — the stub kernel returns input unchanged
- CSV parsing, JSON traversal, or any cleaning pipeline infrastructure — that is Phase 1
- Domain-specific test cases — that is Phase 4
- Writing SPEC.md content — that is Phase 1.1

---

## Phase 1: Foundation — Build Cleaning Pipeline

**Goal:** Build the internal infrastructure that all cleaning rules depend on: CSV parser, JSON traverser, manifest/diagnostic accumulators, and the ordered rule pipeline. The stub `normalize()` from Phase 0 becomes a real pipeline with stub rules.

**Status:** Complete (2026-03-01)

**Depends on:** Phase 0 complete

### 1.1 Define Input/Output Contract

**Status:** Complete | **Priority:** Critical

Translate the SNP v1.3 §6–§7 type definitions into the project's domain specification. This replaces the template SPEC.md placeholder.

**Acceptance Criteria:**
- [x] `SnpConfig` interface documented: `locale` (string | null), `format` ("csv" | "json" | null)
- [x] `SnpResult` interface documented: `cleaned` (string), `manifest` (ManifestEntry[]), `format` ("csv" | "json"), `diagnostics` (Diagnostic[])
- [x] `ManifestEntry` interface documented with `rule`, `path`, and discriminated `ManifestDetail` union
- [x] `Diagnostic` interface documented with `level`, `code`, `message`, `context?`
- [x] Input contract documented: `string` only — no `ArrayBuffer`, no `object[]`
- [x] Output contract documented: same format as input, `cleaned` plugs directly into BIBSS `infer()`
- [x] Error contract documented: parse failures → `cleaned: ""`, error-level diagnostic, never throws
- [x] Format detection rule documented: first non-whitespace char `{` or `[` → JSON, else CSV
- [x] SPEC.md created at `project/SPEC.md`

### 1.2 Kernel Pipeline Infrastructure

**Status:** Complete | **Priority:** Critical

Build the internal parsing, traversal, and pipeline infrastructure inside `src/kernel/transform.ts` (or kernel-internal modules). The stub from Phase 0 becomes a real pipeline.

**Acceptance Criteria:**
- [x] CSV parser implemented within kernel (zero runtime dependencies), RFC 4180 compliant: quoted fields containing commas, newlines within quoted fields, escaped double-quotes (`""`)
- [x] CSV serializer implemented (parse → clean → re-serialize round-trip, preserves original line ending style)
- [x] JSON traversal implemented (recursive visitor over leaf string values, RFC 6901 JSON Pointer paths)
- [x] JSON re-serialization via `JSON.stringify()` (compact output, structural equivalence)
- [x] Manifest accumulator: `PipelineContext.manifest` collects `ManifestEntry[]` across all rules
- [x] Diagnostic accumulator: `PipelineContext.diagnostics` collects `Diagnostic[]` across all rules
- [x] Parse error handling: malformed CSV → `SNP-007`, malformed JSON → `SNP-008`, both produce `cleaned: ""` with `level: "error"`, never throws
- [x] Cleaning pipeline wired: rules execute in order §4.1 → §4.2 → §4.3 → §4.4 → §4.5 → §4.6 → §4.7
- [x] Each rule is a named pure function (stubs/pass-through): `ruleBomStripping`, `ruleTrailingColumnRemoval`, `ruleWhitespaceHygiene`, `ruleEmptyToNull`, `ruleCurrencyStripping`, `ruleBigIntProtection`, `ruleDateNormalization`
- [x] Examples updated: `expected-output.csv` reflects round-trip through real parser/serializer (quoted field preserved)
- [ ] `examples/expected-output.json` — deferred: JSON snapshot example not yet added (snapshot test uses CSV)
- [x] Snapshot test passes with updated examples
- [x] `npm run build` — no TypeScript errors
- [x] `npm test` — 10/10 tests, 3/3 files passed
- [x] `npm run test:purity` — 2 kernel files, no violations

**NOT in scope:**
- Implementing the actual cleaning logic (that is Phase 2 and 3)
- Adding runtime dependencies (CSV parser must be hand-written)

**Decision:**
- ADR-002: Approved 2026-03-01. Principle 5 applies at the semantic boundary and above; SNP operates below that boundary. See DECISIONS.md.

---

## Phase 2: Document-Level Cleaning Rules

**Goal:** Implement cleaning rules that operate on the full document before per-value processing (§4.1–§4.2).

**Status:** Complete (2026-03-01)

**Depends on:** Phase 1 complete

### 2.1 BOM Stripping (§4.1)

**Status:** Complete | **Priority:** High

**Acceptance Criteria:**
- [x] UTF-8 BOM (`\uFEFF`) stripped from start of input string via `charCodeAt(0) === 0xFEFF`
- [x] Diagnostic `SNP-001` (info) emitted when BOM detected and stripped
- [x] No diagnostic emitted when no BOM present
- [x] Manifest entry: `{ rule: "bom-stripping", path: "*", detail: { type: "bom_stripped" } }`
- [x] Input without BOM passes through unchanged
- [x] `npm test` passes

### 2.2 Trailing Column Removal (§4.2, CSV Only)

**Status:** Complete | **Priority:** High

**Acceptance Criteria:**
- [x] Columns where 100% of data cells (excluding header) are empty string or whitespace-only → removed
- [x] Both header entry and corresponding cell in every data row removed
- [x] Diagnostic `SNP-002` (info) per column removed, with context: `{ header, position }`
- [x] Manifest entry per column: `{ type: "column_removed", header, position }`
- [x] A single non-empty value in any row preserves the entire column
- [x] Check scans all rows — no sampling
- [x] Skipped entirely for JSON input (rule only called in CSV pipeline)
- [x] Column order of remaining columns preserved (filter by index, order stable)
- [x] `npm test` passes — 10/10 tests, 3/3 files

---

## Phase 3: Per-Value Cleaning Rules

**Goal:** Implement cleaning rules that operate on individual string values (§4.3–§4.7). Rules run in specified order on every value.

**Status:** Complete (2026-03-01)

**Depends on:** Phase 2 complete

### 3.1 Whitespace Hygiene (§4.3)

**Status:** Complete | **Priority:** High

**Acceptance Criteria:**
- [x] Leading and trailing whitespace stripped (`String.prototype.trim()` equivalent)
- [x] Internal runs of 2+ whitespace chars (spaces, tabs) collapsed to single space
- [x] Non-printable Unicode control chars removed: `\u200B`, `\u200C`, `\u200D`, `\uFEFF` (mid-string), ASCII `\x00`–`\x1F` except `\x09` (tab) and `\x0A` (newline) which are collapsed/stripped
- [x] No manifest entry emitted (universal — recording would produce noise)
- [x] Applied to every string value in both CSV and JSON

### 3.2 Empty-to-Null Coalescence (§4.4)

**Status:** Complete | **Priority:** High

**Acceptance Criteria:**
- [x] After whitespace hygiene: empty string `""` → JSON literal `null`
- [x] Whitespace-only values → `null` (trimmed to `""` by §4.3 first)
- [x] Semantic null vocabulary NOT coalesced: `"N/A"`, `"n/a"`, `"NA"`, `"-"`, `"none"`, `"null"` all preserved as-is
- [x] Manifest entry: one per column (CSV) or property path (JSON), recording count of values coalesced
- [x] Idempotent over already-null values

### 3.3 Currency/Formatting Stripping (§4.5)

**Status:** Complete | **Priority:** High

Implements ECVE v4.1 Appendix A.6 verbatim.

**Acceptance Criteria:**
- [x] Step 1 — Leading currency symbols stripped: `/^[$€£¥₹₩₽₺₱฿]\s*/`
- [x] Step 2 — Thousands-separator commas stripped: `/,(?=\d{3}(?:[,.]|\b))/g`
- [x] Step 3 — Trailing percent sign stripped: `/%$/`
- [x] Steps applied in order on each non-null string value
- [x] All three steps idempotent
- [x] Manifest entry per modified value: `{ type: "currency_stripped", originalValue, cleanedValue, artifacts }`
- [x] Diagnostic `SNP-003` (info) per column/path with `{ path, affectedCount }`
- [x] `"$1,234.56"` → `"1234.56"` (string, not number)
- [x] Does NOT resolve European radix ambiguity (known limitation §14.1)
- [x] Does NOT convert to numeric type

### 3.4 BigInt String Protection (§4.6)

**Status:** Complete | **Priority:** Medium

**Acceptance Criteria:**
- [x] Values matching `/^-?\d{16,}$/` flagged in manifest — value NOT modified
- [x] Manifest entry per flagged value: `{ type: "bigint_flagged", valueLength }`
- [x] Diagnostic `SNP-004` (info) per column/path with `{ path, flaggedCount }`
- [x] 15-digit values: NOT flagged
- [x] Non-digit characters (other than leading `-`): NOT flagged
- [x] Leading `+`: NOT flagged
- [x] Runs after currency stripping: `"$1234567890123456"` → `$` stripped → digits flagged

### 3.5 Locale-Aware Date Normalization (§4.7)

**Status:** Complete | **Priority:** Medium

Implements ECVE v4.1 Appendix A.7 verbatim. Conditional on `config.locale`.

**Acceptance Criteria:**
- [x] Skipped entirely when `config.locale` is `null` (default) — no diagnostics emitted
- [x] `en-US`: `MM/DD/YYYY` → `YYYY-MM-DD` via `/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/`
- [x] `en-GB`: `DD/MM/YYYY` → `YYYY-MM-DD` via `/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/`
- [x] `de-DE`: `DD.MM.YYYY` → `YYYY-MM-DD` via `/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/`
- [x] `ja-JP`: `YYYY/MM/DD` → `YYYY-MM-DD` via `/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/`
- [x] Output always ISO 8601 `YYYY-MM-DD`, months and days zero-padded to 2 digits
- [x] Post-conversion validation: month 1–12, day 1–31 with month-appropriate bounds and leap year for February
- [x] Invalid dates (e.g., month 13) left unconverted, `SNP-005` (warning) emitted with `{ path, value, locale }`
- [x] Diagnostic `SNP-006` (info) per column/path with `{ path, convertedCount, locale }`
- [x] Two-digit years rejected — no conversion
- [x] Datetime strings (date + time) do not match date-only regexes — pass through unchanged
- [x] Manifest entry per converted value: `{ type: "date_converted", originalValue, locale, isoValue }`

---

## Phase 4: Domain Test Suite

**Goal:** Comprehensive test coverage satisfying SNP v1.3 §12. All test cases from §12.2 and property-based invariants from §12.3.

**Status:** Complete (2026-03-01)

**Depends on:** Phase 3 complete

### 4.1 Rule-Level Tests (§12.2)

**Status:** Complete | **Priority:** High

Test file: `tests/domain.test.ts` — 67 tests covering all §12.2 required cases.

**Acceptance Criteria:**
- [x] Test file(s) created in `tests/` following `*.test.ts` convention
- [x] Tests follow patterns in `docs/TESTING_GUIDE.md` (standalone Node scripts, `node:assert`)
- [x] **BOM stripping:** with BOM → stripped + `SNP-001`; without BOM → no change
- [x] **Trailing columns:** 2 trailing empties → removed + 2× `SNP-002`; no empties → no change; one non-empty preserves column
- [x] **Whitespace:** leading/trailing spaces, tabs, internal double-spaces, `\u200B`, mixed control chars
- [x] **Empty-to-null:** `""` → `null`; `" "` → `null`; `"N/A"` → `"N/A"`; `"-"` → `"-"`
- [x] **Currency:** `"$1,234.56"` → `"1234.56"`; `"45%"` → `"45"`; `"£ 100"` → `"100"`; idempotent on clean values
- [x] **BigInt:** 16 digits → flagged; negative 16 digits → flagged; 15 digits → not flagged; non-digit → not flagged; `+` prefix → not flagged; currency stripped first then flagged
- [x] **Date (en-US):** `"03/04/2026"` → `"2026-03-04"`; `"3/4/2026"` → `"2026-03-04"`; month 13 → unchanged + `SNP-005`
- [x] **Date (en-GB):** `"04/03/2026"` → `"2026-03-04"`
- [x] **Date (de-DE):** `"04.03.2026"` → `"2026-03-04"`
- [x] **Date (ja-JP):** `"2026/03/04"` → `"2026-03-04"`
- [x] **Date (no locale):** all date-like values unchanged, no `SNP-005`/`SNP-006`
- [x] **Date (2-digit year):** `"03/04/26"` → unchanged
- [x] **Date (datetime):** `"03/04/2026 14:30:00"` → unchanged
- [x] **CSV parse error:** malformed → `cleaned: ""` + `SNP-007` error
- [x] **JSON parse error:** malformed → `cleaned: ""` + `SNP-008` error
- [x] **Idempotency:** `normalize(normalize(input).cleaned).cleaned === normalize(input).cleaned`
- [x] **Format detection:** `{`/`[` → JSON; else CSV; config override works
- [x] **JSON nested values:** cleaning applies to all leaf strings in nested structures
- [x] **JSON non-string values:** `null`, `true`, `false`, numbers passed through unchanged
- [x] **JSON manifest paths:** RFC 6901 JSON Pointer format (e.g., `"/users/0/price"`)
- [x] **Combined rules:** `" $1,234.56 "` → trimmed → currency stripped → `"1234.56"`
- [x] **Pipeline ordering (currency → date):** `"$03/04/2026"` → `$` stripped by §4.5 → `"03/04/2026"` → converted by §4.7 (with `en-US` locale). Catches pipeline ordering bugs where date values with currency prefixes silently pass through unconverted.
- [x] **CSV RFC 4180 compliance:** quoted fields containing commas (`"a,b"` preserved as single field), newlines within quoted fields, escaped double-quotes (`""` within quoted field → `"`)
- [x] All tests pass via `npm test`

### 4.2 Property-Based Invariants (§12.3)

**Status:** Complete | **Priority:** Medium

Test file: `tests/invariants.test.ts` — 11 tests covering all 7 invariants across multiple inputs and configs.

**Acceptance Criteria:**
- [x] `normalize(I, C)` always terminates (no infinite loops)
- [x] Valid CSV in → valid CSV out with same number of data rows
- [x] Valid JSON in → valid JSON out
- [x] `format` field is always `"csv"` or `"json"`
- [x] Idempotency: double-normalize produces identical `cleaned` to single normalize
- [x] Manifest contains no entries for values that were not modified
- [x] All diagnostic codes match `SNP-0XX` pattern

### 4.3 Determinism Verification

**Status:** Complete | **Priority:** High

Covered by existing `tests/determinism.test.ts` spec test (4 tests) plus idempotency invariants in `tests/invariants.test.ts`.

**Acceptance Criteria:**
- [x] `normalize(input, config).cleaned === normalize(input, config).cleaned` for all test inputs
- [x] Byte-identical output across invocations on the same runtime
- [x] Existing `tests/determinism.test.ts` spec test passes with new kernel

---

## Phase 5: Performance Validation

**Goal:** Verify SNP meets the benchmark targets defined in §9.3.

**Status:** Complete (2026-03-01)

**Depends on:** Phase 4 complete

### 5.1 Benchmark Suite

**Status:** Complete | **Priority:** Low

Benchmark script: `scripts/benchmark.ts` (`npm run benchmark`). Results: `project/BENCHMARKS.md`.

3/7 benchmarks meet targets on the development machine (Windows 10, Node.js 22.x). All 4 standard-sized CSV benchmarks (2,000 × 20) pass except minimal cleaning (1.8× over target due to baseline parse/serialize overhead). Wide CSV, large CSV, and JSON benchmarks exceed targets due to JS execution ceiling on this runtime. The spec notes: "These are targets, not guarantees. Actual performance depends on the runtime." (§9.3)

Optimizations applied: sticky regex CSV parser, index-based substring extraction, fast-path skips for all per-value rules, pre-allocated arrays, GC-reducing JSON traversal.

**Acceptance Criteria:**
- [x] Benchmark harness created (devDependency only, does not affect kernel)
- [ ] Flat CSV, minimal cleaning (2,000 × 20): < 10ms — **~18ms median (1.8× over target)**
- [x] Flat CSV, currency columns (2,000 × 20): < 20ms
- [x] Flat CSV, date columns (2,000 × 20): < 25ms
- [x] Flat CSV, full cleaning (2,000 × 20): < 30ms
- [ ] Wide CSV (2,000 × 500): < 200ms — **~420ms median (2× over target)**
- [ ] Large CSV (100,000 × 20): < 500ms — **~1300ms median (2.5× over target)**
- [ ] JSON nested (2,000 entries, 50 leaf values): < 30ms — **~105ms median (3.5× over target)**
- [x] Results documented in project/
- [x] No runtime dependencies added

---

## Phase 6: Adapters

**Goal:** Expose `normalize()` as a browser-embeddable ES module (primary consumer path) and a CLI development tool. The edge-canonical principle dictates: every FNSR service runs unmodified in a standards-compliant browser. The ES module export is the primary deliverable; the CLI is a convenience wrapper.

**Status:** Complete (2026-03-01)

**Depends on:** Phase 5 complete

### 6.1 ES Module Export (Primary Consumer Path)

**Status:** Complete | **Priority:** Critical

Create a public module entrypoint that re-exports `normalize` and all SNP types from the kernel. This is what ECVE imports. Update `package.json` to point the `exports` field at this entrypoint.

**Acceptance Criteria:**
- [x] `src/adapters/module.ts` created — re-exports `normalize` function and all public types: `SnpConfig`, `SnpResult`, `ManifestEntry`, `ManifestDetail`, `Diagnostic`
- [x] `package.json` `name` changed to `@fnsr/snp`
- [x] `package.json` `description` updated to reflect SNP identity
- [x] `package.json` `keywords` updated to SNP-relevant terms
- [x] `package.json` `exports` field added with conditional exports:
  - `".": { "import": "./dist/adapters/module.js", "types": "./dist/adapters/module.d.ts" }`
- [x] `package.json` `main` field updated to `dist/adapters/module.js`
- [x] `package.json` `types` field updated to `dist/adapters/module.d.ts`
- [x] Zero runtime dependencies — the module is a pure re-export
- [x] `npm run build` passes — TypeScript compiles with no errors
- [x] `npm test` passes — all 88 tests, 5 files
- [x] `npm run test:purity` passes — `module.ts` is in `src/adapters/`, not `src/kernel/`, so purity is unaffected
- [x] Consumer verification: `import { normalize } from "@fnsr/snp"` resolves to `normalize` from `src/kernel/transform.ts`

### 6.2 CLI Adapter

**Status:** Complete | **Priority:** High

Move the CLI entry point from `src/kernel/index.ts` to `src/adapters/cli.ts`. The CLI is a development/testing tool that wraps `normalize()` with filesystem I/O. It reads from a file path argument or stdin, writes `cleaned` to stdout, writes diagnostics to stderr.

**Acceptance Criteria:**
- [x] `src/adapters/cli.ts` created with the CLI logic currently in `src/kernel/index.ts`
- [x] `src/kernel/index.ts` removed — kernel directory contains only `transform.ts`
- [x] CLI imports `normalize` from the kernel (`../kernel/transform.js`)
- [x] CLI reads input from file path argument (existing behavior) or stdin (if no file argument and stdin is piped)
- [x] CLI writes `result.cleaned` to stdout
- [x] CLI writes diagnostics to stderr in format `[SNP-0XX] level: message`
- [x] CLI supports `--locale <locale>` flag to set `config.locale`
- [x] CLI supports `--format csv|json` flag to override format detection
- [x] `package.json` `bin` field added: `{ "snp": "dist/adapters/cli.js" }`
- [x] `package.json` `scripts.start` updated to `node dist/adapters/cli.js`
- [x] `npm run build` passes
- [x] `npm test` passes — all existing tests unaffected (they import directly from kernel)
- [x] `npm run test:purity` passes — kernel no longer contains I/O code

### 6.3 HTTP Adapter

**Status:** Skipped | **Priority:** None

An HTTP adapter is not in scope for SNP. The primary consumer (ECVE) imports `normalize()` as an ES module in the same JS context — no serialization boundary needed. A server-side consumer imports the ES module directly in Node. HTTP makes sense only if SNP needs to serve non-JS clients, which is not on the horizon.

---

## Phase 7: Composition Layer

**Goal:** ~~Orchestrate SNP within the larger ECVE/BIBSS pipeline.~~ **Not applicable for SNP.**

**Status:** Skipped — Out of Scope

SNP is a leaf dependency in the FNSR chain (`SNP → BIBSS → SAS → ECVE`). The composition layer — `NormalizationConcept`, `CleanAndInferSynchronization` — belongs in ECVE's codebase, not SNP's repo. SNP's contract ends at `export { normalize }`.

The three-line orchestration in ECVE is:
```typescript
const snpResult = normalize(raw, snpConfig);
const bibssResult = infer(snpResult.cleaned, bibssConfig);
const sasResult = align(bibssResult.cism, rawHash, sasConfig, snpResult.manifest, fandawsScope);
```

If this chain is packaged as a reusable synchronization, it belongs in a shared FNSR orchestration package, not in SNP.

---

## Phase 8: Publish

**Goal:** Publish `@fnsr/snp` to npm with CI gating and a consumer-facing README.

**Status:** Complete (2026-03-01)

**Depends on:** Phase 6 complete

### 8.1 README

**Status:** Complete | **Priority:** High

**Acceptance Criteria:**
- [x] `README.md` rewritten for `@fnsr/snp` (replaces template README)
- [x] Shows ES module import: `import { normalize } from "@fnsr/snp"`
- [x] Shows the three-line ECVE integration example
- [x] Shows CLI usage: `snp <file>` with `--locale` and `--format` flags
- [x] Documents `SnpConfig` options (locale, format)
- [x] Documents `SnpResult` shape (cleaned, manifest, format, diagnostics)
- [x] Links to SNP v1.3 spec for full rule documentation
- [x] No demo site, no documentation site — the spec is the documentation

### 8.2 CI Gate

**Status:** Complete | **Priority:** High

**Acceptance Criteria:**
- [x] GitHub Actions workflow (`.github/workflows/ci.yml`) runs on push and PR
- [x] CI runs: `npm run build`, `npm test`, `npm run test:purity`
- [x] CI runs benchmarks (`npm run benchmark`) as informational (not blocking)
- [x] Node.js 22.x matrix
- [x] All gates must pass before merge to main

### 8.3 npm Publish

**Status:** Complete | **Priority:** Medium

**Acceptance Criteria:**
- [x] `package.json` version set to `1.3.0` (matches spec version)
- [x] `package.json` `files` field restricts published files to `dist/`, `README.md`, `LICENSE`
- [x] `files` field excludes: `src/`, `tests/`, `scripts/`, `project/`, `docs/`, `examples/`, `dist-tests/`
- [x] `npm pack` produces a clean tarball with only the published files (15 files, 16.7 kB)
- [ ] Published package can be installed and imported: `import { normalize } from "@fnsr/snp"` — **ready to publish, awaiting Orchestrator `npm publish` instruction**

---

## Scope Boundaries (All Phases)

**SNP does:**
- Strip formatting artifacts (BOM, whitespace, currency symbols, thousands separators, percent signs)
- Coalesce empty strings to null
- Flag BigInt-range digit sequences
- Convert locale-specific dates to ISO 8601 (when locale configured)
- Emit a manifest documenting every transformation
- Emit structured diagnostics

**SNP does NOT:**
- Infer types (that is BIBSS)
- Perform semantic coercion: boolean, numeric, temporal, categorical (that is the consumer's semantic adapter)
- Detect date formats or guess locales
- Resolve European radix ambiguity
- Parse natural language dates
- Handle datetime strings (date-only patterns only)
- Compute content hashes (caller responsibility)
- Throw exceptions (returns error diagnostics)
- Make network calls
- Persist data

**Decisions Resolved:**
- [x] ADR-002 (2026-03-01): Principle 5 applies at the semantic boundary and above; SNP operates below it. String-in/string-out contract approved. See DECISIONS.md.
- [x] CLAUDE.md §4 spec test override (2026-03-01): Orchestrator approved one-time rewrite of spec tests for SNP contract. Three guarantees (determinism, no-network, snapshot) preserved; function signature and input type changed.
