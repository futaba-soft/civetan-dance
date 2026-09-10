export type PhaseDEvidenceStatus = Readonly<{
  status: "provisional" | "author-verified"
  acceptance: "blocked-until-revision-bound-evidence" | "revision-bound-evidence-satisfied"
  status_ceiling: "author-verified"
  section: string
  target_revision: string
  resolved_revision: string | null
  resolved_tree_oid: string | null
  evidence_path: string
  evidence_mode: string | null
  evidence_revision: string | null
  failed: number | null
  reasons: readonly string[]
  verified_scope: readonly string[]
  unverified_scope: readonly string[]
}>

export function assess_phase_d_revision_evidence(options: Readonly<{
  evidence_path: string
  section: string
  target_revision: string
  expected_plan_ids: readonly string[]
  expected_manifest: readonly unknown[]
  expected_subject_paths: readonly string[]
  repository_root?: string
}>): PhaseDEvidenceStatus

export function phase_d_reference_evidence(options: Readonly<{
  section: string
  revision: string
  expected_manifest: readonly unknown[]
  expected_subject_paths: readonly string[]
  repository_root?: string
}>): Record<string, unknown> | null
