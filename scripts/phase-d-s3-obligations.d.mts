export interface PhaseDS3Mutation {
  readonly id: string
  readonly forbidden: string
  readonly aliases: readonly string[]
  readonly layer: string
  readonly acceptance_protocol_version: 2
  readonly mutation_recipe: Readonly<Record<string, unknown>>
  readonly semantic_witness: Readonly<Record<string, unknown>>
  readonly protected_profile: "phase-d-s3-full-v1"
  readonly expected_failure: Readonly<{
    process_exit: number
    failure_set: readonly Readonly<{
      obligation_id: string, layer: string, assertion_id: string, failure_code: string
    }>[]
  }>
}
export const PHASE_D_ACCEPTANCE_PROTOCOL_VERSION: 2
export const PHASE_D_S3_MUTATIONS: readonly PhaseDS3Mutation[]
export const PHASE_D_S3_REQUIRED_PLAN_IDS: readonly string[]
export const PHASE_D_S3_SUBJECT_PATHS: readonly string[]
export const PHASE_D_S3_UNVERIFIED_SCOPE: readonly string[]
export const PHASE_D_S3_OBLIGATIONS: readonly Readonly<Record<string, unknown>>[]
export const PHASE_D_S3_STATUS_RECORD: Readonly<{
  status: "provisional" | "author-verified"
  acceptance: "blocked-until-revision-bound-evidence" | "revision-bound-evidence-satisfied"
  target_revision: string
  resolved_revision: string | null
  resolved_tree_oid: string | null
  verified_observations: readonly string[]
  invalidated_evidence: readonly string[]
  blockers_closed_by_protocol_v2: readonly string[]
  status_ceiling: "author-verified"
  evidence_path: string
  evidence_mode: string | null
  evidence_revision: string | null
  failed: number | null
  reasons: readonly string[]
  unverified_scope: readonly string[]
}>
export function phase_d_s3_evidence_status(target_revision: string, options?: Readonly<{
  evidence_path?: string
  repository_root?: string
}>): import("./phase-d-evidence-status.mjs").PhaseDEvidenceStatus
export const PHASE_D_S3_STOPPING_BOUNDARY: Readonly<Record<"C" | "T" | "M" | "N" | "O", readonly string[]>>
export function validate_phase_d_s3_ledger(plans?: readonly PhaseDS3Mutation[]): true
