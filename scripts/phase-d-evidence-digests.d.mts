export const PHASE_D_REQUIRED_STAGES: readonly [
  "baseline-pass", "mutation-applied-once", "semantic-witness-satisfied",
  "mutant-command-run", "target-failure-observed", "restored-control-pass",
]
export function phase_d_canonical_json(value: unknown): string
export function phase_d_sha256(value: string | Uint8Array): string
export function phase_d_subject_manifest_digest(subjects: readonly unknown[]): string
export function phase_d_manifest_digest(plans: readonly unknown[]): string
export function phase_d_result_digest(results: readonly unknown[]): string
export function phase_d_bundle_digest(evidence: Readonly<Record<string, unknown>>): string
