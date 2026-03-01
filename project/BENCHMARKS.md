# SNP v1.3 Benchmark Results

**Date:** 2026-03-01
**Runtime:** Node.js 22.x on Windows 10 Home (x64)
**Script:** `npm run benchmark` (`scripts/benchmark.ts`)

## Results

| Benchmark | Target | Median | Min | Status |
|-----------|--------|--------|-----|--------|
| Flat CSV, minimal cleaning (2,000 x 20) | <10ms | ~18ms | ~14ms | **FAIL** |
| Flat CSV, currency columns (2,000 x 20) | <20ms | ~18ms | ~15ms | PASS |
| Flat CSV, date columns (2,000 x 20) | <25ms | ~20ms | ~17ms | PASS |
| Flat CSV, full cleaning (2,000 x 20) | <30ms | ~21ms | ~19ms | PASS |
| Wide CSV (2,000 x 500) | <200ms | ~420ms | ~390ms | **FAIL** |
| Large CSV (100,000 x 20) | <500ms | ~1300ms | ~1190ms | **FAIL** |
| JSON nested (2,000 entries, 50 leaves) | <30ms | ~105ms | ~90ms | **FAIL** |

**Pass rate:** 3/7 benchmarks meet targets on this machine.

## Analysis

The spec (SNP v1.3 SS9.3) notes: "These are targets, not guarantees. Actual performance depends on the runtime."

### What meets targets

Standard-sized CSV inputs (2,000 x 20) with active cleaning rules (currency, date, full pipeline) meet their targets. This covers the primary use case.

### What does not meet targets

1. **Minimal cleaning (2K x 20):** Misses by ~1.8x. The baseline parse-and-serialize cost dominates when rules are mostly no-ops. The target assumes lower overhead than our RFC 4180-compliant parser provides.

2. **Wide CSV (2K x 500):** Misses by ~2x. Dominated by serializer cost for 1M cells. Scales linearly with column count as expected.

3. **Large CSV (100K x 20):** Misses by ~2.5x. The 17MB input requires ~1.3s, giving ~13 MB/s throughput. JS-level parsing can't match V8's native JSON.parse throughput (~80 MB/s) for the same data size.

4. **JSON nested (2K x 50):** Misses by ~3.5x. `JSON.parse` + `JSON.stringify` alone account for ~60ms of the ~105ms total, leaving ~45ms for traversal and rule application. The 30ms target may assume no re-serialization overhead.

### Optimizations applied

- CSV parser: sticky regex for bulk field scanning (replacing char-by-char loop)
- CSV parser: index-based substring extraction (replacing O(n^2) string concatenation)
- CSV serializer: pre-allocated arrays, direct `indexOf` for quoting checks
- Whitespace hygiene: fast-path regex skip for clean values
- Currency stripping: charCodeAt-based fast path for first/last character
- BigInt protection: length-based early return for values <16 chars
- JSON traversal: reference reuse when no changes made (reduced GC pressure)
- Trailing column removal: pre-computed keep-indices array

### Complexity

All benchmarks confirm O(R x C) linear scaling as required by SS9.1. No sampling, no multi-pass.
