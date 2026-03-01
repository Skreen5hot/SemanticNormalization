/**
 * @fnsr/snp — ES Module Entrypoint
 *
 * Re-exports the normalize function and all public SNP types.
 * This is the primary consumer path: ECVE imports normalize()
 * directly as an ES module in the same JS context.
 */

export {
  normalize,
  type SnpConfig,
  type SnpResult,
  type ManifestEntry,
  type ManifestDetail,
  type Diagnostic,
} from "../kernel/transform.js";
