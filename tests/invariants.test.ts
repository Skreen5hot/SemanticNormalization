/**
 * Property-Based Invariants — SNP v1.3 §12.3
 *
 * Verifies structural guarantees that must hold for any valid input.
 */

import { strictEqual, ok } from "node:assert";
import { normalize } from "../src/kernel/transform.js";

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  \u2713 PASS: ${name}`);
    passed++;
  } catch (error) {
    console.error(`  \u2717 FAIL: ${name}`);
    console.error("   ", error instanceof Error ? error.message : String(error));
    failed++;
  }
}

// --- Test inputs ---

const csvInputs = [
  "name,value\nAlice,100\nBob,200\n",
  "a,b,c\n1,2,3\n4,5,6\n7,8,9\n",
  'name,price\n"$1,234.56",hello\n',
  "single_column\nvalue1\nvalue2\n",
  "name,value,empty\nAlice,100,\nBob,200,\n",
  "\uFEFFname,value\nAlice,100\n",
  "name,value\nAlice,100\n,\n,\nBob,200\n", // has empty rows
];

const jsonInputs = [
  '{"name":"Alice","price":"$100"}',
  '[{"a":1},{"a":2}]',
  '{"nested":{"deep":{"value":"hello"}}}',
  '{"arr":["a","b","c"]}',
  '{"mixed":{"str":"hello","num":42,"bool":true,"nil":null}}',
  '{"empty":"","spaces":"   "}',
];

const configs = [
  {},
  { locale: "en-US" as const },
  { locale: "en-GB" as const },
  { locale: "de-DE" as const },
  { locale: "ja-JP" as const },
];

// =========================================================================
// Invariant 1: normalize always terminates
// (Verified by the fact that these tests complete)
// =========================================================================

console.log("\n--- Invariant 1: Termination ---");

test("normalize terminates for all CSV inputs", () => {
  for (const input of csvInputs) {
    for (const config of configs) {
      normalize(input, config); // will throw or hang if broken
    }
  }
});

test("normalize terminates for all JSON inputs", () => {
  for (const input of jsonInputs) {
    for (const config of configs) {
      normalize(input, config);
    }
  }
});

// =========================================================================
// Invariant 2: Non-empty data rows are preserved; row count difference
// equals manifest rows_removed count
// =========================================================================

console.log("\n--- Invariant 2: Row count accounts for empty row removal ---");

test("Row count difference equals manifest rows_removed count", () => {
  for (const input of csvInputs) {
    const result = normalize(input);
    if (result.cleaned === "") continue; // parse error case
    // Count data rows (exclude header)
    const inputLines = input.replace(/\uFEFF/, "").trim().split(/\r?\n/);
    const outputLines = result.cleaned.trim().split(/\r?\n/);
    const inputDataRows = inputLines.length - 1;
    const outputDataRows = outputLines.length - 1;
    // Sum rows_removed from manifest
    const removedCount = result.manifest
      .filter(m => m.detail.type === "rows_removed")
      .reduce((sum, m) => sum + (m.detail as { count: number }).count, 0);
    strictEqual(outputDataRows + removedCount, inputDataRows,
      `Row count mismatch for input: ${input.substring(0, 40)}...`);
  }
});

test("Every output row contains at least one non-empty cell", () => {
  for (const input of csvInputs) {
    const result = normalize(input);
    if (result.cleaned === "") continue;
    const lines = result.cleaned.trim().split(/\r?\n/);
    for (let i = 1; i < lines.length; i++) { // skip header
      const cells = lines[i].split(",");
      const hasContent = cells.some(c => c.trim() !== "");
      ok(hasContent, `Output row ${i} is empty in: ${input.substring(0, 40)}...`);
    }
  }
});

// =========================================================================
// Invariant 3: Valid JSON in → valid JSON out
// =========================================================================

console.log("\n--- Invariant 3: JSON validity preserved ---");

test("JSON output is always valid JSON", () => {
  for (const input of jsonInputs) {
    for (const config of configs) {
      const result = normalize(input, config);
      if (result.cleaned === "") continue; // parse error case
      // Should not throw
      JSON.parse(result.cleaned);
    }
  }
});

// =========================================================================
// Invariant 4: format field is always "csv" or "json"
// =========================================================================

console.log("\n--- Invariant 4: format field validity ---");

test("format is always 'csv' or 'json'", () => {
  for (const input of [...csvInputs, ...jsonInputs]) {
    for (const config of configs) {
      const result = normalize(input, config);
      ok(
        result.format === "csv" || result.format === "json",
        `Unexpected format: ${result.format}`,
      );
    }
  }
});

// =========================================================================
// Invariant 5: Idempotency — double-normalize ≡ single normalize
// =========================================================================

console.log("\n--- Invariant 5: Idempotency ---");

test("CSV: double-normalize equals single normalize", () => {
  for (const input of csvInputs) {
    for (const config of configs) {
      const first = normalize(input, config);
      if (first.cleaned === "") continue;
      const second = normalize(first.cleaned, config);
      strictEqual(second.cleaned, first.cleaned,
        `Idempotency failed for input: ${input.substring(0, 40)}...`);
    }
  }
});

test("JSON: double-normalize equals single normalize", () => {
  for (const input of jsonInputs) {
    for (const config of configs) {
      const first = normalize(input, config);
      if (first.cleaned === "") continue;
      const second = normalize(first.cleaned, config);
      strictEqual(second.cleaned, first.cleaned,
        `Idempotency failed for input: ${input.substring(0, 40)}...`);
    }
  }
});

// =========================================================================
// Invariant 6: Manifest contains no entries for unmodified values
// =========================================================================

console.log("\n--- Invariant 6: No spurious manifest entries ---");

test("Clean input produces no manifest entries", () => {
  // Input with no formatting artifacts
  const csvClean = "name,value\nAlice,100\nBob,200\n";
  const result = normalize(csvClean);
  strictEqual(result.manifest.length, 0,
    `Expected 0 manifest entries for clean CSV, got ${result.manifest.length}`);
});

test("Clean JSON produces no manifest entries", () => {
  const jsonClean = '{"name":"Alice","value":"100"}';
  const result = normalize(jsonClean);
  strictEqual(result.manifest.length, 0,
    `Expected 0 manifest entries for clean JSON, got ${result.manifest.length}`);
});

// =========================================================================
// Invariant 7: All diagnostics have valid SNP-0XX codes
// =========================================================================

console.log("\n--- Invariant 7: Diagnostic code format ---");

test("All diagnostic codes match SNP-0XX pattern", () => {
  const allInputs = [...csvInputs, ...jsonInputs];
  const codePattern = /^SNP-\d{3}$/;

  for (const input of allInputs) {
    for (const config of configs) {
      const result = normalize(input, config);
      for (const diag of result.diagnostics) {
        ok(
          codePattern.test(diag.code),
          `Invalid diagnostic code: "${diag.code}" for input: ${input.substring(0, 30)}...`,
        );
      }
    }
  }
});

// Also test error cases
test("Parse error diagnostic codes match SNP-0XX pattern", () => {
  const malformedCsv = 'a,b\n"unclosed\n';
  const malformedJson = '{invalid}';

  const csvResult = normalize(malformedCsv);
  for (const diag of csvResult.diagnostics) {
    ok(/^SNP-\d{3}$/.test(diag.code), `Invalid code: ${diag.code}`);
  }

  const jsonResult = normalize(malformedJson, { format: "json" });
  for (const diag of jsonResult.diagnostics) {
    ok(/^SNP-\d{3}$/.test(diag.code), `Invalid code: ${diag.code}`);
  }
});

// =========================================================================
// Summary
// =========================================================================

console.log(`\n  ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
