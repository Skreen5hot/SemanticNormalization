/**
 * Benchmark Suite — SNP v1.3 §9.3
 *
 * Generates synthetic data and measures normalize() throughput
 * against the benchmark targets defined in the specification.
 *
 * Usage: npm run benchmark
 */

import { normalize } from "../src/kernel/transform.js";
import { performance } from "node:perf_hooks";

// ---------------------------------------------------------------------------
// Data generators
// ---------------------------------------------------------------------------

function generateCsvRow(cols: number, variant: "minimal" | "currency" | "date" | "full"): string {
  const cells: string[] = [];
  for (let c = 0; c < cols; c++) {
    switch (variant) {
      case "minimal":
        // Plain values with occasional whitespace artifacts
        cells.push(c % 5 === 0 ? `  value_${c}  ` : `value_${c}`);
        break;
      case "currency":
        // ~5 currency columns out of 20
        if (c < 5) {
          const amount = (Math.floor(c * 1234.56 * 100) / 100).toFixed(2);
          const parts = amount.split(".");
          // Add thousands separators deterministically
          const intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
          cells.push(`$${intPart}.${parts[1]}`);
        } else {
          cells.push(`value_${c}`);
        }
        break;
      case "date":
        // ~3 date columns out of 20
        if (c < 3) {
          const month = ((c * 3 + 1) % 12) + 1;
          const day = ((c * 7 + 1) % 28) + 1;
          cells.push(`${String(month).padStart(2, "0")}/${String(day).padStart(2, "0")}/2026`);
        } else {
          cells.push(`value_${c}`);
        }
        break;
      case "full":
        // Mix of all artifact types
        if (c < 3) {
          const amount = (Math.floor(c * 9876.54 * 100) / 100).toFixed(2);
          const parts = amount.split(".");
          const intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
          cells.push(`$${intPart}.${parts[1]}`);
        } else if (c < 6) {
          const month = ((c * 3 + 1) % 12) + 1;
          const day = ((c * 7 + 1) % 28) + 1;
          cells.push(`${String(month).padStart(2, "0")}/${String(day).padStart(2, "0")}/2026`);
        } else if (c < 8) {
          cells.push(""); // empty → null
        } else if (c < 10) {
          cells.push(`  padded_${c}  `);
        } else {
          cells.push(`value_${c}`);
        }
        break;
    }
  }
  return cells.join(",");
}

function generateCsv(rows: number, cols: number, variant: "minimal" | "currency" | "date" | "full"): string {
  const header = Array.from({ length: cols }, (_, i) => `col_${i}`).join(",");
  const lines = [header];
  for (let r = 0; r < rows; r++) {
    lines.push(generateCsvRow(cols, variant));
  }
  return lines.join("\n") + "\n";
}

function generateJson(entries: number, leafValues: number): string {
  const items: Record<string, unknown>[] = [];
  for (let i = 0; i < entries; i++) {
    const item: Record<string, unknown> = {};
    for (let j = 0; j < leafValues; j++) {
      if (j < 5) {
        const amount = (Math.floor(j * 1234.56 * 100) / 100).toFixed(2);
        item[`price_${j}`] = `$${amount}`;
      } else if (j < 8) {
        const month = ((j * 3 + 1) % 12) + 1;
        const day = ((j * 7 + 1) % 28) + 1;
        item[`date_${j}`] = `${String(month).padStart(2, "0")}/${String(day).padStart(2, "0")}/2026`;
      } else if (j < 10) {
        item[`empty_${j}`] = "";
      } else {
        item[`field_${j}`] = `  value_${j}  `;
      }
    }
    items.push(item);
  }
  return JSON.stringify(items);
}

// ---------------------------------------------------------------------------
// Benchmark runner
// ---------------------------------------------------------------------------

interface BenchmarkCase {
  name: string;
  targetMs: number;
  input: string;
  config?: Parameters<typeof normalize>[1];
}

function runBenchmark(bc: BenchmarkCase, warmupRuns: number = 5, measuredRuns: number = 20): {
  name: string;
  targetMs: number;
  medianMs: number;
  pass: boolean;
  times: number[];
} {
  // Warmup
  for (let i = 0; i < warmupRuns; i++) {
    normalize(bc.input, bc.config);
  }

  // Measured runs
  const times: number[] = [];
  for (let i = 0; i < measuredRuns; i++) {
    const start = performance.now();
    normalize(bc.input, bc.config);
    const end = performance.now();
    times.push(end - start);
  }

  // Median
  times.sort((a, b) => a - b);
  const medianMs = times[Math.floor(times.length / 2)];

  return {
    name: bc.name,
    targetMs: bc.targetMs,
    medianMs,
    pass: medianMs < bc.targetMs,
    times,
  };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

console.log("=== SNP v1.3 §9.3 Performance Benchmarks ===\n");
console.log("Generating synthetic data...\n");

const cases: BenchmarkCase[] = [
  {
    name: "Flat CSV, minimal cleaning (2,000 × 20)",
    targetMs: 10,
    input: generateCsv(2000, 20, "minimal"),
  },
  {
    name: "Flat CSV, currency columns (2,000 × 20)",
    targetMs: 20,
    input: generateCsv(2000, 20, "currency"),
  },
  {
    name: "Flat CSV, date columns (2,000 × 20)",
    targetMs: 25,
    input: generateCsv(2000, 20, "date"),
    config: { locale: "en-US" },
  },
  {
    name: "Flat CSV, full cleaning (2,000 × 20)",
    targetMs: 30,
    input: generateCsv(2000, 20, "full"),
    config: { locale: "en-US" },
  },
  {
    name: "Wide CSV (2,000 × 500)",
    targetMs: 200,
    input: generateCsv(2000, 500, "full"),
    config: { locale: "en-US" },
  },
  {
    name: "Large CSV (100,000 × 20)",
    targetMs: 500,
    input: generateCsv(100000, 20, "full"),
    config: { locale: "en-US" },
  },
  {
    name: "JSON nested (2,000 entries, 50 leaf values)",
    targetMs: 30,
    input: generateJson(2000, 50),
    config: { locale: "en-US" },
  },
];

let allPass = true;
const results: ReturnType<typeof runBenchmark>[] = [];

for (const bc of cases) {
  const inputSizeKB = (bc.input.length / 1024).toFixed(0);
  process.stdout.write(`  ${bc.name} (${inputSizeKB} KB)... `);
  const result = runBenchmark(bc);
  results.push(result);

  const status = result.pass ? "\u2713 PASS" : "\u2717 FAIL";
  const color = result.pass ? "" : "";
  console.log(`${status}: ${result.medianMs.toFixed(2)}ms (target: <${result.targetMs}ms)`);

  if (!result.pass) allPass = false;
}

// Summary table
console.log("\n--- Summary ---\n");
console.log("| Benchmark | Target | Median | Min | Max | Status |");
console.log("|-----------|--------|--------|-----|-----|--------|");
for (const r of results) {
  const min = Math.min(...r.times).toFixed(2);
  const max = Math.max(...r.times).toFixed(2);
  const status = r.pass ? "PASS" : "FAIL";
  console.log(`| ${r.name} | <${r.targetMs}ms | ${r.medianMs.toFixed(2)}ms | ${min}ms | ${max}ms | ${status} |`);
}

console.log(`\n${allPass ? "All benchmarks passed." : "Some benchmarks failed."}`);
if (!allPass) {
  console.log("\nNote: §9.3 states these are targets, not guarantees.");
  console.log("Actual performance depends on the runtime environment.");
}
