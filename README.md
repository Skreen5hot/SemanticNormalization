# @fnsr/snp

Semantic Normalization Proxy — deterministic format cleaning for CSV and JSON data.

SNP strips formatting artifacts (currency symbols, thousands separators, percent signs, BOM characters, trailing empty columns, locale-specific dates) from raw data, producing a cleaned string in the same format as the input. Zero runtime dependencies.

## Install

```bash
npm install @fnsr/snp
```

## Usage

### ES Module (primary consumer path)

```typescript
import { normalize } from "@fnsr/snp";

const result = normalize(csvString);
// result.cleaned  — cleaned CSV string
// result.manifest — array of transformations applied
// result.format   — "csv" or "json"
// result.diagnostics — structured messages (info/warning/error)
```

With locale-aware date normalization:

```typescript
const result = normalize(csvString, { locale: "en-US" });
// "03/04/2026" → "2026-03-04"
```

### ECVE integration

```typescript
import { normalize } from "@fnsr/snp";

const snpResult = normalize(raw, snpConfig);
const bibssResult = infer(snpResult.cleaned, bibssConfig);
const sasResult = align(bibssResult.cism, rawHash, sasConfig, snpResult.manifest, fandawsScope);
```

### CLI

```bash
# From file
snp data.csv
snp data.json --locale en-GB

# From stdin
cat data.csv | snp --locale de-DE --format csv
```

Options:
- `--locale <locale>` — Enable date normalization (`en-US`, `en-GB`, `de-DE`, `ja-JP`)
- `--format csv|json` — Override format auto-detection
- `--help` — Show usage

Cleaned output goes to stdout. Diagnostics go to stderr.

## API

### `normalize(input: string, config?: Partial<SnpConfig>): SnpResult`

#### `SnpConfig`

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `locale` | `"en-US" \| "en-GB" \| "de-DE" \| "ja-JP" \| null` | `null` | Locale for date normalization. `null` skips dates. |
| `format` | `"csv" \| "json" \| null` | `null` | Override format detection. `null` auto-detects. |

#### `SnpResult`

| Field | Type | Description |
|-------|------|-------------|
| `cleaned` | `string` | Cleaned data in the same format as input |
| `manifest` | `ManifestEntry[]` | Log of every transformation applied |
| `format` | `"csv" \| "json"` | Detected or configured format |
| `diagnostics` | `Diagnostic[]` | Structured messages (`info`, `warning`, `error`) |

## Cleaning Rules

Rules execute in this order on every input:

| Rule | Scope | What it does |
|------|-------|-------------|
| BOM Stripping | Document | Removes UTF-8 BOM (`\uFEFF`) |
| Trailing Column Removal | Document, CSV only | Removes columns where 100% of data cells are empty |
| Whitespace Hygiene | Per-value | Trims, collapses runs, removes control characters |
| Empty-to-Null Coalescence | Per-value | `""` → `null` (preserves `"N/A"`, `"-"`, etc.) |
| Currency/Formatting Stripping | Per-value | Strips `$€£¥₹₩₽₺₱฿`, thousands commas, trailing `%` |
| BigInt String Protection | Per-value | Flags 16+ digit integers in manifest (no modification) |
| Date Normalization | Per-value, conditional | Converts locale dates to ISO 8601 `YYYY-MM-DD` |

See the [SNP v1.3 specification](project/snp-v1.3.md) for full rule documentation.

## License

[MIT](LICENSE)
