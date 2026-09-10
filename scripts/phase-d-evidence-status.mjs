import { readFileSync } from "node:fs"

const freeze = (value) => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child)
    Object.freeze(value)
  }
  return value
}

const provisional = ({ evidence_path, section, target_revision, reasons, evidence_mode = null,
  evidence_revision = null, failed = null }) => freeze({
  status: "provisional",
  acceptance: "blocked-until-revision-bound-evidence",
  status_ceiling: "author-verified",
  section,
  target_revision,
  evidence_path,
  evidence_mode,
  evidence_revision,
  failed,
  reasons,
})

export const assess_phase_d_revision_evidence = ({
  evidence_path, section, target_revision, expected_plan_count,
}) => {
  let evidence
  try {
    evidence = JSON.parse(readFileSync(evidence_path, "utf8"))
  } catch (error) {
    return provisional({ evidence_path, section, target_revision,
      reasons: [error?.code === "ENOENT" ? "evidence-missing" : "evidence-unreadable"] })
  }

  const results = Array.isArray(evidence.results) ? evidence.results : []
  const result_failures = results.filter(({ status }) => status !== "pass").length
  const declared_failures = Number.isInteger(evidence.failed) && evidence.failed >= 0 ? evidence.failed : 0
  const failed = Math.max(result_failures, declared_failures)
  const evidence_revision = evidence.before?.revision ?? null
  const reasons = []
  if (evidence.protocol_version !== 2 || evidence.schema !== "phase-d-acceptance-v2")
    reasons.push("protocol-mismatch")
  if (evidence.section !== section) reasons.push("section-mismatch")
  if (evidence.evidence_mode !== "revision") reasons.push("evidence-mode-not-revision")
  if (failed !== 0) reasons.push("failed-results")
  if (!Array.isArray(evidence.results) || evidence.results.length !== expected_plan_count)
    reasons.push("plan-count-mismatch")
  if (evidence_revision !== target_revision || evidence.after?.revision !== target_revision)
    reasons.push("revision-mismatch")

  if (reasons.length) return provisional({
    evidence_path, section, target_revision, reasons,
    evidence_mode: evidence.evidence_mode ?? null, evidence_revision, failed,
  })
  return freeze({
    status: "author-verified",
    acceptance: "revision-bound-evidence-satisfied",
    status_ceiling: "author-verified",
    section,
    target_revision,
    evidence_path,
    evidence_mode: evidence.evidence_mode,
    evidence_revision,
    failed,
    reasons: [],
  })
}
