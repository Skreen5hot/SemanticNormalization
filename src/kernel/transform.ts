/**
 * SNP Kernel — Semantic Normalization Proxy
 *
 * Pure function: string → SnpResult
 * MUST be deterministic. MUST NOT perform I/O.
 * MUST NOT reference Date, Math.random, fetch, or any non-deterministic API.
 */

// ---------------------------------------------------------------------------
// Types (SNP v1.3 §6–§7)
// ---------------------------------------------------------------------------

/** Configuration for the normalize function. */
export interface SnpConfig {
  /**
   * Locale hint for date normalization (§4.7).
   * If null, date normalization is skipped entirely.
   * Supported values: "en-US", "en-GB", "de-DE", "ja-JP".
   * Default: null.
   */
  locale: string | null;

  /**
   * Override format detection.
   * If null, SNP auto-detects: first non-whitespace char is { or [ → JSON, else CSV.
   * Default: null (auto-detect).
   */
  format: "csv" | "json" | null;
}

/** Result of the normalize function. */
export interface SnpResult {
  /** Cleaned data in the same format as input. */
  cleaned: string;

  /** Mutation log documenting every transformation applied. */
  manifest: ManifestEntry[];

  /** Detected or configured input format. */
  format: "csv" | "json";

  /** Structured diagnostic messages. */
  diagnostics: Diagnostic[];
}

/** A single manifest entry recording one transformation. */
export interface ManifestEntry {
  /** Cleaning rule that produced this entry. */
  rule: string;

  /**
   * Location affected.
   * - CSV: column header name.
   * - JSON: RFC 6901 JSON Pointer path.
   * - Document-level: "*".
   */
  path: string;

  /** What changed. */
  detail: ManifestDetail;
}

/** Discriminated union of manifest detail types. */
export type ManifestDetail =
  | { type: "bom_stripped" }
  | { type: "column_removed"; header: string; position: number }
  | { type: "rows_removed"; count: number; positions: number[]; truncated?: boolean }
  | { type: "null_coalescence"; count: number }
  | { type: "currency_stripped"; originalValue: string; cleanedValue: string; artifacts: string[] }
  | { type: "bigint_flagged"; valueLength: number }
  | { type: "date_converted"; originalValue: string; locale: string; isoValue: string };

/** Structured diagnostic message. */
export interface Diagnostic {
  level: "info" | "warning" | "error";
  code: string;
  message: string;
  context?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG: SnpConfig = {
  locale: null,
  format: null,
};

// ---------------------------------------------------------------------------
// Pipeline context — accumulates manifest and diagnostics across rules
// ---------------------------------------------------------------------------

interface PipelineContext {
  config: SnpConfig;
  format: "csv" | "json";
  manifest: ManifestEntry[];
  diagnostics: Diagnostic[];
  /** Per-path null coalescence counts (§4.4). Flushed to manifest after processing. */
  nullCounts: Map<string, number>;
  /** Per-path currency stripping counts (§4.5). Flushed to diagnostics after processing. */
  currencyCounts: Map<string, number>;
  /** Per-path BigInt flagged counts (§4.6). Flushed to diagnostics after processing. */
  bigintCounts: Map<string, number>;
  /** Per-path date conversion counts (§4.7). Flushed to diagnostics after processing. */
  dateCounts: Map<string, number>;
}

// ---------------------------------------------------------------------------
// Normalize — public API
// ---------------------------------------------------------------------------

/**
 * Clean formatting artifacts from raw data.
 *
 * Input: Raw CSV or JSON string.
 * Output: Cleaned string in the same format, plus manifest and diagnostics.
 */
export function normalize(
  input: string,
  config?: Partial<SnpConfig>,
): SnpResult {
  const resolved: SnpConfig = { ...DEFAULT_CONFIG, ...config };
  const format = detectFormat(input, resolved.format);

  const ctx: PipelineContext = {
    config: resolved,
    format,
    manifest: [],
    diagnostics: [],
    nullCounts: new Map(),
    currencyCounts: new Map(),
    bigintCounts: new Map(),
    dateCounts: new Map(),
  };

  // --- §4.1 BOM Stripping (document-level) ---
  let data = ruleBomStripping(input, ctx);

  if (format === "csv") {
    return normalizeCSV(data, ctx);
  } else {
    return normalizeJSON(data, ctx);
  }
}

// ---------------------------------------------------------------------------
// CSV pipeline
// ---------------------------------------------------------------------------

function normalizeCSV(data: string, ctx: PipelineContext): SnpResult {
  // Detect line ending style from input to preserve it in output
  const lineEnding = data.indexOf("\r\n") !== -1 ? "\r\n" : "\n";

  // Parse
  const parseResult = parseCsv(data);
  if (parseResult.error) {
    ctx.diagnostics.push({
      level: "error",
      code: "SNP-007",
      message: parseResult.error.message,
      context: { row: parseResult.error.row, message: parseResult.error.message },
    });
    return { cleaned: "", manifest: ctx.manifest, format: "csv", diagnostics: ctx.diagnostics };
  }

  let rows = parseResult.rows;
  const headers = rows[0] ?? [];

  // --- §4.2 Trailing Column Removal (document-level, CSV only) ---
  rows = ruleTrailingColumnRemoval(rows, headers, ctx);

  // --- §4.2.1 Empty Row Removal (document-level, CSV only) ---
  rows = ruleEmptyRowRemoval(rows, ctx);

  // Updated headers after column removal
  const currentHeaders = rows[0] ?? [];
  const colCount = currentHeaders.length;

  // Pre-compute path array to avoid repeated lookup in inner loop
  const paths: string[] = new Array(colCount);
  for (let c = 0; c < colCount; c++) {
    paths[c] = currentHeaders[c] ?? `column_${c}`;
  }

  // --- Per-value rules §4.3–§4.7 ---
  // cleanedRows stores string | null since §4.4 can produce null
  const cleanedRows: (string | null)[][] = new Array(rows.length);
  cleanedRows[0] = rows[0]; // preserve header row as-is
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const cleanedRow: (string | null)[] = new Array(row.length);
    for (let c = 0; c < row.length; c++) {
      cleanedRow[c] = applyPerValueRules(row[c], paths[c], ctx);
    }
    cleanedRows[r] = cleanedRow;
  }

  // Flush per-value diagnostics (accumulated counts → manifest + diagnostics)
  flushPerValueDiagnostics(ctx);

  // Serialize with original line ending style
  const cleaned = serializeCsv(cleanedRows, lineEnding);
  return { cleaned, manifest: ctx.manifest, format: "csv", diagnostics: ctx.diagnostics };
}

// ---------------------------------------------------------------------------
// JSON pipeline
// ---------------------------------------------------------------------------

function normalizeJSON(data: string, ctx: PipelineContext): SnpResult {
  // Parse
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch (e) {
    const msg = e instanceof SyntaxError ? e.message : String(e);
    // Try to extract position from error message
    const posMatch = msg.match(/position\s+(\d+)/i);
    const position = posMatch ? Number(posMatch[1]) : undefined;
    ctx.diagnostics.push({
      level: "error",
      code: "SNP-008",
      message: msg,
      context: { position, message: msg },
    });
    return { cleaned: "", manifest: ctx.manifest, format: "json", diagnostics: ctx.diagnostics };
  }

  // §4.2 trailing column removal: skipped for JSON (no-op)

  // Traverse and clean leaf string values
  const cleaned = traverseAndClean(parsed, "", ctx);

  // Flush per-value diagnostics (accumulated counts → manifest + diagnostics)
  flushPerValueDiagnostics(ctx);

  // Re-serialize (compact output)
  const result = JSON.stringify(cleaned);
  return { cleaned: result, manifest: ctx.manifest, format: "json", diagnostics: ctx.diagnostics };
}

/**
 * Recursively traverse a parsed JSON value.
 * Apply per-value cleaning rules to every leaf string.
 * Preserve all non-string values unchanged.
 * Returns the original reference when nothing was modified (reduces GC pressure).
 */
function traverseAndClean(
  value: unknown,
  pointer: string,
  ctx: PipelineContext,
): unknown {
  if (value === null || typeof value === "boolean" || typeof value === "number") {
    return value;
  }

  if (typeof value === "string") {
    return applyPerValueRules(value, pointer, ctx);
  }

  if (Array.isArray(value)) {
    let changed = false;
    const result = new Array(value.length);
    for (let i = 0; i < value.length; i++) {
      const cleaned = traverseAndClean(value[i], `${pointer}/${i}`, ctx);
      result[i] = cleaned;
      if (cleaned !== value[i]) changed = true;
    }
    return changed ? result : value;
  }

  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    let changed = false;
    const result: Record<string, unknown> = {};
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      // RFC 6901: escape ~ as ~0, / as ~1 in JSON Pointer tokens
      const escapedKey = key.indexOf("~") !== -1 || key.indexOf("/") !== -1
        ? key.replace(/~/g, "~0").replace(/\//g, "~1")
        : key;
      const cleaned = traverseAndClean(obj[key], `${pointer}/${escapedKey}`, ctx);
      result[key] = cleaned;
      if (cleaned !== obj[key]) changed = true;
    }
    return changed ? result : value;
  }

  return value;
}

// ---------------------------------------------------------------------------
// Per-value rule pipeline (§4.3–§4.7)
// ---------------------------------------------------------------------------

/**
 * Apply all per-value cleaning rules in order.
 * Each rule is a named pure function.
 */
function applyPerValueRules(
  value: string,
  path: string,
  ctx: PipelineContext,
): string | null {
  // §4.3 Whitespace Hygiene
  let result: string = ruleWhitespaceHygiene(value);

  // §4.4 Empty-to-Null Coalescence
  if (result === "") {
    return ruleEmptyToNull(result, path, ctx);
  }

  // §4.5 Currency/Formatting Stripping
  result = ruleCurrencyStripping(result, path, ctx);

  // §4.6 BigInt String Protection
  result = ruleBigIntProtection(result, path, ctx);

  // §4.7 Locale-Aware Date Normalization
  result = ruleDateNormalization(result, path, ctx);

  return result;
}

/**
 * Flush accumulated per-path counts into manifest entries and diagnostics.
 * Called once after all per-value processing is complete.
 */
function flushPerValueDiagnostics(ctx: PipelineContext): void {
  // §4.4 Null coalescence — manifest entries (no diagnostic code for this rule)
  for (const [path, count] of ctx.nullCounts) {
    ctx.manifest.push({
      rule: "empty-to-null",
      path,
      detail: { type: "null_coalescence", count },
    });
  }

  // §4.5 Currency stripping — SNP-003 diagnostic per path
  for (const [path, affectedCount] of ctx.currencyCounts) {
    ctx.diagnostics.push({
      level: "info",
      code: "SNP-003",
      message: `Currency/formatting stripping applied to "${path}"`,
      context: { path, affectedCount },
    });
  }

  // §4.6 BigInt protection — SNP-004 diagnostic per path
  for (const [path, flaggedCount] of ctx.bigintCounts) {
    ctx.diagnostics.push({
      level: "info",
      code: "SNP-004",
      message: `BigInt-protected values detected in "${path}"`,
      context: { path, flaggedCount },
    });
  }

  // §4.7 Date normalization — SNP-006 diagnostic per path
  for (const [path, convertedCount] of ctx.dateCounts) {
    ctx.diagnostics.push({
      level: "info",
      code: "SNP-006",
      message: `Date normalization applied to "${path}"`,
      context: { path, convertedCount, locale: ctx.config.locale },
    });
  }
}

// ---------------------------------------------------------------------------
// Cleaning rule implementations
// ---------------------------------------------------------------------------

/** §4.1 BOM Stripping — document-level. */
function ruleBomStripping(input: string, ctx: PipelineContext): string {
  if (input.charCodeAt(0) === 0xFEFF) {
    ctx.manifest.push({
      rule: "bom-stripping",
      path: "*",
      detail: { type: "bom_stripped" },
    });
    ctx.diagnostics.push({
      level: "info",
      code: "SNP-001",
      message: "BOM detected and stripped",
    });
    return input.slice(1);
  }
  return input;
}

/** §4.2 Trailing Column Removal — CSV only, document-level. */
function ruleTrailingColumnRemoval(
  rows: string[][],
  headers: string[],
  ctx: PipelineContext,
): string[][] {
  if (rows.length <= 1) {
    return rows;
  }

  // Identify columns where 100% of data cells (excluding header) are empty/whitespace-only
  const colCount = headers.length;
  const emptyColumns: boolean[] = new Array(colCount).fill(true);

  for (let r = 1; r < rows.length; r++) {
    for (let c = 0; c < colCount; c++) {
      if (emptyColumns[c] && rows[r][c] !== undefined && rows[r][c].trim() !== "") {
        emptyColumns[c] = false;
      }
    }
  }

  // Collect indices of empty columns to remove
  const removeIndices: number[] = [];
  for (let c = 0; c < colCount; c++) {
    if (emptyColumns[c]) {
      removeIndices.push(c);
    }
  }

  if (removeIndices.length === 0) {
    return rows;
  }

  // Emit manifest and diagnostics for each removed column
  for (const idx of removeIndices) {
    const header = headers[idx] ?? `column_${idx}`;
    ctx.manifest.push({
      rule: "trailing-column-removal",
      path: "*",
      detail: { type: "column_removed", header, position: idx },
    });
    ctx.diagnostics.push({
      level: "info",
      code: "SNP-002",
      message: `Trailing column removed: "${header}" at position ${idx}`,
      context: { header, position: idx },
    });
  }

  // Build a keep-list of column indices (avoids Set lookup per cell)
  const removeSet = new Set(removeIndices);
  const keepIndices: number[] = [];
  for (let c = 0; c < colCount; c++) {
    if (!removeSet.has(c)) keepIndices.push(c);
  }

  // Filter columns from all rows using index list
  const result: string[][] = new Array(rows.length);
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const newRow: string[] = new Array(keepIndices.length);
    for (let k = 0; k < keepIndices.length; k++) {
      newRow[k] = row[keepIndices[k]];
    }
    result[r] = newRow;
  }
  return result;
}

// ---------------------------------------------------------------------------
// §4.2.1 Empty Row Removal — document-level, CSV only
// ---------------------------------------------------------------------------

/** §4.2.1 Empty Row Removal — removes data rows where every cell is empty/whitespace-only. */
function ruleEmptyRowRemoval(
  rows: string[][],
  ctx: PipelineContext,
): string[][] {
  if (rows.length <= 1) return rows; // header only or empty

  const positions: number[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    let empty = true;
    for (let c = 0; c < row.length; c++) {
      if (row[c].trim() !== "") {
        empty = false;
        break;
      }
    }
    if (empty) {
      positions.push(r - 1); // 0-indexed relative to data rows
    }
  }

  if (positions.length === 0) return rows;

  const count = positions.length;
  const truncated = count > 100;
  const cappedPositions = truncated ? positions.slice(0, 100) : positions;

  ctx.manifest.push({
    rule: "empty-row-removal",
    path: "*",
    detail: {
      type: "rows_removed",
      count,
      positions: cappedPositions,
      ...(truncated ? { truncated: true } : {}),
    },
  });

  ctx.diagnostics.push({
    level: "info",
    code: "SNP-009",
    message: `Removed ${count} empty row${count !== 1 ? "s" : ""}`,
    context: { count, positions: cappedPositions },
  });

  // Build set of array indices to remove (1-based since header is index 0)
  const removeSet = new Set<number>();
  for (const pos of positions) {
    removeSet.add(pos + 1); // convert data-row position back to array index
  }

  const result: string[][] = [rows[0]]; // always keep header
  for (let r = 1; r < rows.length; r++) {
    if (!removeSet.has(r)) {
      result.push(rows[r]);
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// §4.3 Whitespace Hygiene — per-value
// No manifest entry emitted (universal, noise-free).
// ---------------------------------------------------------------------------

/** Regex for non-printable control chars to remove (excluding tab \x09 and newline \x0A). */
const CONTROL_CHARS = /[\x00-\x08\x0B-\x1F\u200B\u200C\u200D\uFEFF]/g;

/** Regex for runs of 2+ whitespace chars (spaces, tabs, newlines) to collapse. */
const WHITESPACE_RUNS = /[ \t\n\r]{2,}/g;

/** Fast-path check: does the value need any whitespace hygiene? */
const NEEDS_HYGIENE = /[\x00-\x1F\u200B\u200C\u200D\uFEFF]|^ | $|  /;

function ruleWhitespaceHygiene(value: string): string {
  // Fast path: most values are clean
  if (!NEEDS_HYGIENE.test(value)) return value;
  // Step 3: Remove non-printable Unicode control characters (before trim so they don't become leading/trailing)
  let result = value.replace(CONTROL_CHARS, "");
  // Step 1: Strip leading and trailing whitespace
  result = result.trim();
  // Step 2: Collapse internal whitespace runs to single space
  result = result.replace(WHITESPACE_RUNS, " ");
  return result;
}

// ---------------------------------------------------------------------------
// §4.4 Empty-to-Null Coalescence — per-value
// Manifest: one entry per path, recording count.
// The pipeline calls this only when value === "" (after whitespace hygiene).
// We accumulate counts per path and emit manifest entries at the end.
// For simplicity, we track counts in the pipeline context.
// ---------------------------------------------------------------------------

function ruleEmptyToNull(
  _value: string,
  path: string,
  ctx: PipelineContext,
): null {
  ctx.nullCounts.set(path, (ctx.nullCounts.get(path) ?? 0) + 1);
  return null;
}

// ---------------------------------------------------------------------------
// §4.5 Currency/Formatting Stripping — per-value
// Implements ECVE v4.1 Appendix A.6 verbatim.
// ---------------------------------------------------------------------------

/** Step 1: Leading currency symbols + optional trailing whitespace. */
const CURRENCY_SYMBOL = /^[$€£¥₹₩₽₺₱฿]\s*/;

/** Step 2: Thousands-separator commas. */
const THOUSANDS_SEP = /,(?=\d{3}(?:[,.]|\b))/g;

/** Step 3: Trailing percent sign. */
const TRAILING_PERCENT = /%$/;

/** Fast-path: currency symbol code points for quick first-char check. */
const CURRENCY_CODES = new Set([
  0x24,   // $
  0x20AC, // €
  0xA3,   // £
  0xA5,   // ¥
  0x20B9, // ₹
  0x20A9, // ₩
  0x20BD, // ₽
  0x20BA, // ₺
  0x20B1, // ₱
  0x0E3F, // ฿
]);

function ruleCurrencyStripping(
  value: string,
  path: string,
  ctx: PipelineContext,
): string {
  // Fast path: skip if no currency indicators present
  const firstChar = value.charCodeAt(0);
  const lastChar = value.charCodeAt(value.length - 1);
  const hasCurrency = CURRENCY_CODES.has(firstChar);
  const hasComma = value.indexOf(",") !== -1;
  const hasPercent = lastChar === 0x25; // %
  if (!hasCurrency && !hasComma && !hasPercent) return value;

  const original = value;
  const artifacts: string[] = [];

  // Step 1 — Leading currency symbols
  if (hasCurrency) {
    const currencyMatch = CURRENCY_SYMBOL.exec(value);
    if (currencyMatch) {
      artifacts.push(currencyMatch[0].trim());
      value = value.slice(currencyMatch[0].length);
    }
  }

  // Step 2 — Thousands separators
  if (hasComma) {
    const beforeSep = value;
    value = value.replace(THOUSANDS_SEP, "");
    if (value !== beforeSep) {
      const sepCount = beforeSep.length - value.length;
      artifacts.push(`${sepCount} thousands separator(s)`);
    }
  }

  // Step 3 — Trailing percent
  if (hasPercent && value.charCodeAt(value.length - 1) === 0x25) {
    artifacts.push("%");
    value = value.slice(0, -1);
  }

  if (value !== original) {
    ctx.manifest.push({
      rule: "currency-stripping",
      path,
      detail: { type: "currency_stripped", originalValue: original, cleanedValue: value, artifacts },
    });
    ctx.currencyCounts.set(path, (ctx.currencyCounts.get(path) ?? 0) + 1);
  }

  return value;
}

// ---------------------------------------------------------------------------
// §4.6 BigInt String Protection — per-value, flag only
// Values matching /^-?\d{16,}$/ are flagged but NOT modified.
// ---------------------------------------------------------------------------

const BIGINT_PATTERN = /^-?\d{16,}$/;

function ruleBigIntProtection(
  value: string,
  path: string,
  ctx: PipelineContext,
): string {
  // Fast path: value must be at least 16 chars (or 17 with leading minus) to match
  if (value.length < 16) return value;
  if (BIGINT_PATTERN.test(value)) {
    ctx.manifest.push({
      rule: "bigint-protection",
      path,
      detail: { type: "bigint_flagged", valueLength: value.length },
    });
    ctx.bigintCounts.set(path, (ctx.bigintCounts.get(path) ?? 0) + 1);
  }
  return value;
}

// ---------------------------------------------------------------------------
// §4.7 Locale-Aware Date Normalization — per-value, conditional
// Implements ECVE v4.1 Appendix A.7 verbatim.
// Runs only when config.locale is set.
// ---------------------------------------------------------------------------

/** Date patterns keyed by locale. Each returns [year, month, day] from match groups. */
const DATE_PATTERNS: Record<string, { regex: RegExp; extract: (m: RegExpExecArray) => [string, string, string] }> = {
  "en-US": {
    regex: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
    extract: (m) => [m[3], m[1], m[2]], // MM/DD/YYYY → [YYYY, MM, DD]
  },
  "en-GB": {
    regex: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
    extract: (m) => [m[3], m[2], m[1]], // DD/MM/YYYY → [YYYY, MM, DD]
  },
  "de-DE": {
    regex: /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/,
    extract: (m) => [m[3], m[2], m[1]], // DD.MM.YYYY → [YYYY, MM, DD]
  },
  "ja-JP": {
    regex: /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/,
    extract: (m) => [m[1], m[2], m[3]], // YYYY/MM/DD → [YYYY, MM, DD]
  },
};

/** Days in each month (non-leap year). February handled separately. */
const DAYS_IN_MONTH = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function isValidDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12) return false;
  let maxDay = DAYS_IN_MONTH[month];
  if (month === 2 && isLeapYear(year)) maxDay = 29;
  return day >= 1 && day <= maxDay;
}

function ruleDateNormalization(
  value: string,
  path: string,
  ctx: PipelineContext,
): string {
  const locale = ctx.config.locale;
  if (locale === null) return value;

  const pattern = DATE_PATTERNS[locale];
  if (!pattern) return value;

  const match = pattern.regex.exec(value);
  if (!match) return value;

  const [yearStr, monthStr, dayStr] = pattern.extract(match);
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (!isValidDate(year, month, day)) {
    ctx.diagnostics.push({
      level: "warning",
      code: "SNP-005",
      message: `Date regex matched but validation failed: "${value}"`,
      context: { path, value, locale },
    });
    return value;
  }

  const isoValue = `${yearStr}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  ctx.manifest.push({
    rule: "date-normalization",
    path,
    detail: { type: "date_converted", originalValue: value, locale, isoValue },
  });
  ctx.dateCounts.set(path, (ctx.dateCounts.get(path) ?? 0) + 1);

  return isoValue;
}

// ---------------------------------------------------------------------------
// Format detection
// ---------------------------------------------------------------------------

function detectFormat(
  input: string,
  override: "csv" | "json" | null,
): "csv" | "json" {
  if (override !== null) {
    return override;
  }
  const trimmed = input.trimStart();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    return "json";
  }
  return "csv";
}

// ---------------------------------------------------------------------------
// CSV Parser — RFC 4180 compliant, zero dependencies
// ---------------------------------------------------------------------------

interface CsvParseResult {
  rows: string[][];
  error: { message: string; row: number } | null;
}

/** Sticky regex to match unquoted field content — stops at comma, CR, LF, or quote. */
const UNQUOTED_FIELD = /[^,\r\n"]*/y;

/** Sticky regex to scan quoted field content until a double-quote. */
const QUOTED_SCAN = /[^"]*/y;

/**
 * Parse a CSV string into a 2D array of strings.
 * RFC 4180 compliant:
 *   - Quoted fields may contain commas, newlines, and escaped double-quotes ("").
 *   - Unquoted fields end at comma or line boundary.
 *   - CRLF and LF line endings supported.
 *
 * Optimized: uses V8-native sticky regex for bulk field scanning.
 */
function parseCsv(input: string): CsvParseResult {
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;
  let currentRow = 1;
  const len = input.length;

  while (i < len) {
    if (input.charCodeAt(i) === 0x22 /* " */) {
      // Quoted field — use sticky regex to scan in bulk
      i++; // skip opening quote
      const fieldStart = i;
      let hasEscapedQuotes = false;

      // Scan to next quote using native regex
      while (i < len) {
        QUOTED_SCAN.lastIndex = i;
        QUOTED_SCAN.exec(input);
        i = QUOTED_SCAN.lastIndex;

        if (i >= len) break; // unclosed

        // We're at a quote character
        if (i + 1 < len && input.charCodeAt(i + 1) === 0x22 /* " */) {
          hasEscapedQuotes = true;
          i += 2; // skip escaped quote pair
        } else {
          break; // end of quoted field
        }
      }

      if (i >= len) {
        return {
          rows: [],
          error: {
            message: `Unclosed quoted field at row ${currentRow}`,
            row: currentRow,
          },
        };
      }

      let field = input.substring(fieldStart, i);
      if (hasEscapedQuotes) {
        field = field.replace(/""/g, '"');
      }
      row.push(field);
      i++; // skip closing quote

    } else {
      // Unquoted field — use sticky regex for fast scanning
      UNQUOTED_FIELD.lastIndex = i;
      const m = UNQUOTED_FIELD.exec(input)!;
      const fieldEnd = UNQUOTED_FIELD.lastIndex;

      // Check if we stopped at a quote (malformed)
      if (fieldEnd < len && input.charCodeAt(fieldEnd) === 0x22 && fieldEnd > i) {
        return {
          rows: [],
          error: {
            message: `Unexpected quote in unquoted field at row ${currentRow}`,
            row: currentRow,
          },
        };
      }

      row.push(m[0]);
      i = fieldEnd;
    }

    // After field: check delimiter
    if (i < len) {
      const next = input.charCodeAt(i);
      if (next === 0x2C /* , */) {
        i++;
      } else if (next === 0x0D /* \r */) {
        rows.push(row);
        row = [];
        currentRow++;
        i++;
        if (i < len && input.charCodeAt(i) === 0x0A /* \n */) i++;
      } else if (next === 0x0A /* \n */) {
        rows.push(row);
        row = [];
        currentRow++;
        i++;
      }
    }
  }

  // Push the last row (if there's content)
  if (row.length > 0) {
    rows.push(row);
  }

  return { rows, error: null };
}

// ---------------------------------------------------------------------------
// CSV Serializer
// ---------------------------------------------------------------------------

/**
 * Serialize a 2D array of values back to a CSV string.
 * Values containing commas, quotes, or newlines are quoted.
 * Null values are serialized as empty string.
 */
function serializeCsv(rows: (string | null)[][], lineEnding: string = "\n"): string {
  const lines: string[] = new Array(rows.length);
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const cells: string[] = new Array(row.length);
    for (let c = 0; c < row.length; c++) {
      const cell = row[c];
      if (cell === null || cell === "") {
        cells[c] = "";
      } else if (cell.indexOf(",") !== -1 || cell.indexOf('"') !== -1 || cell.indexOf("\n") !== -1 || cell.indexOf("\r") !== -1) {
        cells[c] = '"' + cell.replace(/"/g, '""') + '"';
      } else {
        cells[c] = cell;
      }
    }
    lines[r] = cells.join(",");
  }
  return lines.join(lineEnding) + lineEnding;
}
