/**
 * Determinism Test
 *
 * Verifies that the kernel normalize produces identical output
 * when invoked multiple times with the same input.
 *
 * This is Spec Test #1 from ARCHITECTURE.md.
 */

import { deepStrictEqual, strictEqual } from "node:assert";
import { normalize } from "../src/kernel/transform.js";

const csvInput = `name,price,date
Alice,$1,234.56,03/04/2026
Bob,$789.00,05/06/2026`;

const jsonInput = `{"users":[{"name":"Alice","price":"$1,234.56"}]}`;

let passed = 0;
let failed = 0;

// Test 1: CSV — structural equality across invocations
try {
  const output1 = normalize(csvInput);
  const output2 = normalize(csvInput);
  deepStrictEqual(output1, output2);
  console.log("  \u2713 PASS: normalize(csv) produces structurally identical output on repeated invocation");
  passed++;
} catch (error) {
  console.error("  \u2717 FAIL: normalize(csv) produced structurally different output on repeated invocation");
  console.error(" ", error instanceof Error ? error.message : String(error));
  failed++;
}

// Test 2: JSON — structural equality across invocations
try {
  const output1 = normalize(jsonInput);
  const output2 = normalize(jsonInput);
  deepStrictEqual(output1, output2);
  console.log("  \u2713 PASS: normalize(json) produces structurally identical output on repeated invocation");
  passed++;
} catch (error) {
  console.error("  \u2717 FAIL: normalize(json) produced structurally different output on repeated invocation");
  console.error(" ", error instanceof Error ? error.message : String(error));
  failed++;
}

// Test 3: cleaned string equality (catches serialization differences)
try {
  const output1 = normalize(csvInput);
  const output2 = normalize(csvInput);
  strictEqual(output1.cleaned, output2.cleaned);
  console.log("  \u2713 PASS: cleaned strings are identical across invocations");
  passed++;
} catch (error) {
  console.error("  \u2717 FAIL: cleaned strings differ across invocations");
  console.error(" ", error instanceof Error ? error.message : String(error));
  failed++;
}

// Test 4: format detection is deterministic
try {
  strictEqual(normalize(csvInput).format, "csv");
  strictEqual(normalize(jsonInput).format, "json");
  console.log("  \u2713 PASS: format detection is deterministic");
  passed++;
} catch (error) {
  console.error("  \u2717 FAIL: format detection is not deterministic");
  console.error(" ", error instanceof Error ? error.message : String(error));
  failed++;
}

// Summary
console.log(`\n  ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
