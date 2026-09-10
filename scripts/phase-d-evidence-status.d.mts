export type PhaseDEvidenceStatus = Readonly<{
  status: "provisional" | "author-verified"
  acceptance: "blocked-until-revision-bound-evidence" | "revision-bound-evidence-satisfied"
  status_ceiling: "author-verified"
  section: string
  target_revision: string
  evidence_path: string
  evidence_mode: string | null
  evidence_revision: string | null
  failed: number | null
  reasons: readonly string[]
}>

export function assess_phase_d_revision_evidence(options: Readonly<{
  evidence_path: string
  section: string
  target_revision: string
  expected_plan_count: number
}>): PhaseDEvidenceStatus
