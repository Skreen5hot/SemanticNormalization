#!/usr/bin/env node
/**
 * CLI Adapter for @fnsr/snp
 *
 * Reads CSV or JSON input from a file argument or stdin,
 * invokes normalize(), writes cleaned output to stdout,
 * writes diagnostics to stderr.
 *
 * Usage:
 *   snp <input-file> [--locale en-US] [--format csv|json]
 *   cat data.csv | snp [--locale en-US] [--format csv|json]
 */

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { normalize } from "../kernel/transform.js";
import type { SnpConfig } from "../kernel/transform.js";

function parseArgs(argv: string[]): {
  filePath: string | null;
  locale: string | null;
  format: "csv" | "json" | null;
} {
  let filePath: string | null = null;
  let locale: string | null = null;
  let format: "csv" | "json" | null = null;

  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg === "--locale" && i + 1 < argv.length) {
      locale = argv[i + 1];
      i += 2;
    } else if (arg === "--format" && i + 1 < argv.length) {
      const val = argv[i + 1];
      if (val !== "csv" && val !== "json") {
        process.stderr.write(`Invalid format: ${val}. Must be "csv" or "json".\n`);
        process.exit(1);
      }
      format = val;
      i += 2;
    } else if (arg === "--help" || arg === "-h") {
      process.stderr.write(
        `Usage: snp <input-file> [--locale <locale>] [--format csv|json]\n` +
        `       cat data.csv | snp [--locale <locale>] [--format csv|json]\n\n` +
        `Options:\n` +
        `  --locale <locale>   Set locale for date normalization (e.g., en-US, en-GB, de-DE, ja-JP)\n` +
        `  --format csv|json   Override format detection\n` +
        `  --help, -h          Show this help message\n`
      );
      process.exit(0);
    } else if (!arg.startsWith("--")) {
      filePath = arg;
      i += 1;
    } else {
      process.stderr.write(`Unknown option: ${arg}\n`);
      process.exit(1);
    }
  }

  return { filePath, locale, format };
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf-8");
}

async function main(): Promise<void> {
  const { filePath, locale, format } = parseArgs(process.argv.slice(2));

  let raw: string;

  if (filePath) {
    const fullPath = resolve(filePath);
    try {
      raw = await readFile(fullPath, "utf-8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        process.stderr.write(`File not found: ${fullPath}\n`);
      } else {
        process.stderr.write(
          `Error: ${error instanceof Error ? error.message : String(error)}\n`
        );
      }
      process.exit(1);
    }
  } else if (!process.stdin.isTTY) {
    raw = await readStdin();
  } else {
    process.stderr.write(
      `Usage: snp <input-file> [--locale <locale>] [--format csv|json]\n` +
      `       cat data.csv | snp [--locale <locale>] [--format csv|json]\n`
    );
    process.exit(1);
  }

  const config: Partial<SnpConfig> = {};
  if (locale !== null) config.locale = locale;
  if (format !== null) config.format = format;

  const result = normalize(raw!, config);

  process.stdout.write(result.cleaned);

  for (const diag of result.diagnostics) {
    process.stderr.write(`[${diag.code}] ${diag.level}: ${diag.message}\n`);
  }
}

main();
