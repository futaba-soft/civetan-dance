export type PhaseDS2Status =
  | "specified" | "red-observed" | "green-after-fix" | "provisional" | "author-verified"
  | "independently-challenged" | "accepted"
export type PhaseDS2Layer = "normal" | "wiring" | "challenge"

export interface PhaseDS2Execution {
  readonly acceptance_protocol_version: 2
  readonly forbidden_variant_id: string
  readonly mutation_recipe: Readonly<{
    recipe_id: string
    target: string
    operation: "replace-once"
    before: string
    after: string
  }>
  readonly semantic_witness: Readonly<Record<string, unknown>>
  readonly protected_profile: "phase-d-s2-probe-v1"
  readonly expected_failure: Readonly<{
    process_exit: number
    failure_set: readonly Readonly<{
      obligation_id: string
      layer: PhaseDS2Layer
      assertion_id: string
      failure_code: string
    }>[]
  }>
  readonly evidence: Readonly<{ status: string, output: string, required_stages: readonly string[] }>
  readonly handler_key: string
}

export interface PhaseDS2Obligation {
  readonly id: string
  readonly claim: string
  readonly counterimplementations: readonly string[]
  readonly setup: string
  readonly stimulus: string
  readonly observation: string
  readonly oracle: string
  readonly layers: readonly PhaseDS2Layer[]
  readonly execution: Readonly<Partial<Record<PhaseDS2Layer, PhaseDS2Execution>>>
  readonly status: PhaseDS2Status
  readonly decision?: string
  readonly residual_risk?: string
  readonly tracking?: string
  readonly independent_review?: Readonly<{
    reviewer: string
    revision: string
    command_digest: string
    result_digest: string
  }>
}

export interface PhaseDS2ExecutionPlan extends PhaseDS2Execution {
  readonly id: string
  readonly layer: PhaseDS2Layer
}

export const PHASE_D_S2_SUBJECT_PATHS: readonly string[]
export const PHASE_D_S2_UNVERIFIED_SCOPE: readonly string[]
export const PHASE_D_S2_STATUS_RECORD: Readonly<{
  status: "provisional" | "author-verified"
  acceptance: "blocked-until-revision-bound-evidence" | "revision-bound-evidence-satisfied"
  status_ceiling: "author-verified"
  section: "phase-d-s2"
  target_revision: string
  resolved_revision: string | null
  resolved_tree_oid: string | null
  evidence_path: string
  evidence_mode: string | null
  evidence_revision: string | null
  failed: number | null
  reasons: readonly string[]
  unverified_scope: readonly string[]
}>
export function phase_d_s2_evidence_status(target_revision: string, options?: Readonly<{
  evidence_path?: string
  repository_root?: string
}>): import("./phase-d-evidence-status.mjs").PhaseDEvidenceStatus
export const PHASE_D_S2_OBLIGATIONS: readonly PhaseDS2Obligation[]
export const PHASE_D_S2_STOPPING_BOUNDARY: Readonly<{
  revision: string
  C: readonly Readonly<{ id: string, claim: string, layers: readonly PhaseDS2Layer[] }>[]
  T: readonly string[]
  M: readonly Readonly<{ recipe_id: string, target: string, operation: string }>[]
  N: readonly string[]
  O: readonly string[]
}>
export const PHASE_D_S2_DEFERRED_RISKS: readonly Readonly<{
  id: string
  decision: string
  risk: string
  tracking: string
}>[]
export function phase_d_s2_execution_plans(obligations?: readonly PhaseDS2Obligation[]): PhaseDS2ExecutionPlan[]
export function phase_d_s2_required_dispatches(obligations?: readonly PhaseDS2Obligation[]): string[]
export function validate_phase_d_s2_execution_plan(plan: PhaseDS2ExecutionPlan): true
export function validate_phase_d_s2_registry(
  registry: readonly Readonly<{ id: string, layer: PhaseDS2Layer }>[],
  executor_keys?: readonly string[],
  obligations?: readonly PhaseDS2Obligation[],
): true
