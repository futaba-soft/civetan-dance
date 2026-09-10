import { createHash } from "node:crypto"

export const PHASE_D_REQUIRED_STAGES = Object.freeze([
  "baseline-pass", "mutation-applied-once", "semantic-witness-satisfied",
  "mutant-command-run", "target-failure-observed", "restored-control-pass",
])

export const phase_d_canonical_json = (value) => JSON.stringify(value)

export const phase_d_sha256 = (value) => createHash("sha256").update(value).digest("hex")

export const phase_d_subject_manifest_digest = (subjects) =>
  phase_d_sha256(phase_d_canonical_json(subjects))

export const phase_d_manifest_digest = (plans) =>
  phase_d_sha256(phase_d_canonical_json(plans))

export const phase_d_result_digest = (results) =>
  phase_d_sha256(phase_d_canonical_json(results))

export const phase_d_bundle_digest = (evidence) => {
  const unsigned = Object.fromEntries(Object.entries(evidence)
    .filter(([key]) => key !== "bundle_digest"))
  return phase_d_sha256(phase_d_canonical_json(unsigned))
}
