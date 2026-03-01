# SNP Domain Specification

<!--
  This documents the input/output contract for the SNP kernel.
  Authoritative source: project/snp-v1.3.md (SNP v1.3 Technical Specification)
-->

## Domain

The Semantic Normalization Proxy (SNP) is a deterministic, client-side format cleaning engine. It ingests raw CSV or JSON strings and strips formatting artifacts — currency symbols, thousands separators, percentage signs, BOM characters, trailing empty columns, and locale-specific date notation — producing a cleaned string in the same format as the input.

SNP operates strictly upstream of BIBSS. It satisfies the clean-input assumption documented in BIBSS v1.3 §2.5.

## Input Contract

```typescript
normalize(input: string, config?: Partial<SnpConfig>): SnpResult
```

**Input type:** `string` only.

- No `ArrayBuffer` — the caller decodes to string via `TextDecoder` before invoking SNP.
- No `object[]` — SNP operates on serialized data, not pre-parsed objects.

**Format detection:** If `config.format` is null (default), SNP auto-detects:
- First non-whitespace character is `{` or `[` → JSON
- Everything else → CSV

## Configuration

```typescript
interface SnpConfig {
  /** Locale hint for date normalization (§4.7). Default: null (skip dates). */
  locale: "en-US" | "en-GB" | "de-DE" | "ja-JP" | null;

  /** Override format detection. Default: null (auto-detect). */
  format: "csv" | "json" | null;
}
```

Default: `{ locale: null, format: null }`

## Output Contract

```typescript
interface SnpResult {
  /** Cleaned data in the same format as input. Plugs directly into BIBSS.infer(). */
  cleaned: string;

  /** Mutation log documenting every transformation applied. */
  manifest: ManifestEntry[];

  /** Detected or configured input format. */
  format: "csv" | "json";

  /** Structured diagnostic messages. */
  diagnostics: Diagnostic[];
}
```

**Format preservation:** CSV in → cleaned CSV out. JSON in → cleaned JSON out.

**Error contract:** Parse failures produce `cleaned: ""` with an error-level diagnostic (`SNP-007` for CSV, `SNP-008` for JSON). The function never throws.

## Manifest

```typescript
interface ManifestEntry {
  /** Cleaning rule that produced this entry. */
  rule: string;

  /**
   * Location affected.
   * - CSV: column header name (e.g., "Price (USD)").
   * - JSON: RFC 6901 JSON Pointer path (e.g., "/users/0/price").
   * - Document-level: "*".
   */
  path: string;

  /** What changed. */
  detail: ManifestDetail;
}

type ManifestDetail =
  | { type: "bom_stripped" }
  | { type: "column_removed"; header: string; position: number }
  | { type: "rows_removed"; count: number; positions: number[]; truncated?: boolean }
  | { type: "null_coalescence"; count: number }
  | { type: "currency_stripped"; originalValue: string; cleanedValue: string; artifacts: string[] }
  | { type: "bigint_flagged"; valueLength: number }
  | { type: "date_converted"; originalValue: string; locale: string; isoValue: string };
```

## Diagnostics

```typescript
interface Diagnostic {
  level: "info" | "warning" | "error";
  code: string;
  message: string;
  context?: Record<string, unknown>;
}
```

| Code | Level | Condition |
|------|-------|-----------|
| `SNP-001` | info | BOM detected and stripped |
| `SNP-002` | info | Trailing column removed |
| `SNP-003` | info | Currency/formatting stripping applied |
| `SNP-004` | info | BigInt-protected values detected |
| `SNP-005` | warning | Date regex matched but validation failed |
| `SNP-006` | info | Date normalization applied |
| `SNP-007` | error | CSV parse failure |
| `SNP-008` | error | JSON parse failure |
| `SNP-009` | info | Empty rows removed |

## Cleaning Rules (execution order)

| § | Rule | Scope | Destructive |
|---|------|-------|-------------|
| 4.1 | BOM Stripping | Document-level | Yes |
| 4.2 | Trailing Column Removal | Document-level, CSV only | Yes |
| 4.2.1 | Empty Row Removal | Document-level, CSV only | Yes |
| 4.3 | Whitespace Hygiene | Per-value | Yes |
| 4.4 | Empty-to-Null Coalescence | Per-value | Yes |
| 4.5 | Currency/Formatting Stripping | Per-value | Yes |
| 4.6 | BigInt String Protection | Per-value | No (flag only) |
| 4.7 | Locale-Aware Date Normalization | Per-value, conditional | Conditional |

Rules execute in this order. All per-value rules are unconditional — no column-level analysis, no frequency thresholds, no profiling.

## What SNP Does NOT Do

- Infer types (BIBSS)
- Perform semantic coercion (consumer semantic adapter)
- Detect date formats or guess locales
- Resolve European radix ambiguity
- Compute content hashes (caller responsibility)
- Make network calls
- Persist data
