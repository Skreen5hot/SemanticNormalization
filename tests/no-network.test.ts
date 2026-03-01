/**
 * No-Network Test
 *
 * Verifies that the kernel normalize does not make any network calls.
 * Stubs globalThis.fetch and XMLHttpRequest (if present), failing if
 * either is invoked during kernel execution.
 *
 * This is Spec Test #2 from ARCHITECTURE.md.
 */

import { normalize } from "../src/kernel/transform.js";

let passed = 0;
let failed = 0;

// --- Stub fetch ---
let fetchCalled = false;
let fetchUrl = "";
const originalFetch = globalThis.fetch;

globalThis.fetch = (async (input: string | URL | Request, _init?: unknown) => {
  fetchCalled = true;
  fetchUrl = String(input);
  throw new Error(`Network call detected: ${fetchUrl}`);
}) as typeof globalThis.fetch;

// --- Stub XMLHttpRequest ---
let xhrInstantiated = false;
const originalXHR = (globalThis as Record<string, unknown>)["XMLHttpRequest"];

(globalThis as Record<string, unknown>)["XMLHttpRequest"] = class StubXHR {
  constructor() {
    xhrInstantiated = true;
    throw new Error("XMLHttpRequest instantiation detected during kernel execution");
  }
};

// --- Run normalize with CSV ---
const csvInput = `name,price\nAlice,$100\nBob,$200`;

try {
  normalize(csvInput);

  if (fetchCalled) {
    console.error(`  \u2717 FAIL: kernel invoked fetch during CSV normalize (URL: ${fetchUrl})`);
    failed++;
  } else {
    console.log("  \u2713 PASS: kernel does not invoke fetch during CSV normalize");
    passed++;
  }

  if (xhrInstantiated) {
    console.error("  \u2717 FAIL: kernel instantiated XMLHttpRequest during CSV normalize");
    failed++;
  } else {
    console.log("  \u2713 PASS: kernel does not instantiate XMLHttpRequest during CSV normalize");
    passed++;
  }
} catch (error) {
  console.error("  \u2717 FAIL: kernel threw during CSV no-network test");
  console.error(" ", error instanceof Error ? error.message : String(error));
  failed++;
}

// --- Reset stubs ---
fetchCalled = false;
fetchUrl = "";
xhrInstantiated = false;

// --- Run normalize with JSON ---
const jsonInput = `{"name":"Alice","price":"$100"}`;

try {
  normalize(jsonInput);

  if (fetchCalled) {
    console.error(`  \u2717 FAIL: kernel invoked fetch during JSON normalize (URL: ${fetchUrl})`);
    failed++;
  } else {
    console.log("  \u2713 PASS: kernel does not invoke fetch during JSON normalize");
    passed++;
  }

  if (xhrInstantiated) {
    console.error("  \u2717 FAIL: kernel instantiated XMLHttpRequest during JSON normalize");
    failed++;
  } else {
    console.log("  \u2713 PASS: kernel does not instantiate XMLHttpRequest during JSON normalize");
    passed++;
  }
} catch (error) {
  console.error("  \u2717 FAIL: kernel threw during JSON no-network test");
  console.error(" ", error instanceof Error ? error.message : String(error));
  failed++;
} finally {
  // Restore originals
  globalThis.fetch = originalFetch;
  (globalThis as Record<string, unknown>)["XMLHttpRequest"] = originalXHR;
}

// Summary
console.log(`\n  ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
