/**
 * Snapshot Test
 *
 * Verifies that normalize(examples/input.csv) produces output
 * that matches examples/expected-output.csv.
 *
 * This is Spec Test #3 from ARCHITECTURE.md.
 */

import { readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { strictEqual } from "node:assert";
import { normalize } from "../src/kernel/transform.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Resolve paths relative to project root (tests/ is one level down from dist-tests/tests/)
const projectRoot = resolve(__dirname, "..", "..");
const inputPath = resolve(projectRoot, "examples", "input.csv");
const expectedPath = resolve(projectRoot, "examples", "expected-output.csv");

let passed = 0;
let failed = 0;

async function main(): Promise<void> {
  const input = await readFile(inputPath, "utf-8");
  const expected = await readFile(expectedPath, "utf-8");

  const result = normalize(input);

  // Compare cleaned output to expected
  try {
    strictEqual(result.cleaned, expected);
    console.log("  \u2713 PASS: normalize output matches expected-output.csv");
    passed++;
  } catch (error) {
    console.error("  \u2717 FAIL: normalize output does not match expected-output.csv");
    console.error("\n  Expected:\n" + expected);
    console.error("\n  Actual:\n" + result.cleaned);
    failed++;
  }

  // Verify format detection
  try {
    strictEqual(result.format, "csv");
    console.log("  \u2713 PASS: format detected as csv");
    passed++;
  } catch (error) {
    console.error("  \u2717 FAIL: format not detected as csv");
    console.error("  Actual format:", result.format);
    failed++;
  }
}

await main();

// Summary
console.log(`\n  ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
