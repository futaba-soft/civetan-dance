import { fileURLToPath } from "node:url"
import { assess_phase_d_revision_evidence } from "./phase-d-evidence-status.mjs"

const freeze = (value) => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child)
    Object.freeze(value)
  }
  return value
}

export const PHASE_D_ACCEPTANCE_PROTOCOL_VERSION = 2

const plan = (id, forbidden, mutation_recipe, witness_kind, failure_code, aliases = []) => freeze({
  id, layer: "challenge", forbidden, aliases,
  acceptance_protocol_version: PHASE_D_ACCEPTANCE_PROTOCOL_VERSION,
  mutation_recipe: { recipe_id: id, ...mutation_recipe },
  semantic_witness: { witness_id: `${id}-W`, kind: witness_kind },
  protected_profile: "phase-d-s3-full-v1",
  expected_failure: {
    process_exit: 1,
    failure_set: [{ obligation_id: id, layer: "challenge", assertion_id: `${id}-rejected`, failure_code }],
  },
})

export const PHASE_D_S3_MUTATIONS = freeze([
  plan("S3-C01-MARKER-DELETE", "one listed docs scenario disappears", {
    operation: "replace-once", target: "docs/browser-testing.md",
    before: '<!-- phase-d-s3 {"scenario_id":"uncheck-public"',
    after: '<!-- phase-d-s3-removed {"scenario_id":"uncheck-public"',
  }, "marker-count-two", "MARKER_SET", ["S3-M02-MARKER-SHRINK", "S3-N03-MARKER-DELETE"]),
  plan("S3-C02-LIVE-PROJECTION-DRIFT", "one live projection value differs from docs and the closed profile", {
    operation: "replace-once", target: "spec-browser/examples/capture-download-public.spec.civet",
    before: '"expected_value":"report.csv"', after: '"expected_value":"other.csv"',
  }, "live-projection-drift", "EXECUTION_PROFILE", ["S3-N02-LIVE-P-FIELD"]),
  plan("S3-C03-LIVE-IMPORT-OMITTED", "the live source omits a required public import", {
    operation: "replace-once", target: "spec-browser/examples/capture-download-public.spec.civet",
    before: 'import { after_all, describe, should, subject } from "civetan-dance"\n', after: "",
  }, "required-import-omitted", "SOURCE_MISMATCH", ["S3-M06-OMIT-IMPORT"]),
  plan("S3-C04-UNCHECK-PRECONDITION", "docs and live both start the uncheck target unchecked", {
    operation: "edit-set", edits: [
      { target: "docs/browser-testing.md", before: '<input type="checkbox" checked>', after: '<input type="checkbox">', count: 1 },
      { target: "spec-browser/examples/uncheck-public.spec.civet", before: '<input type="checkbox" checked>', after: '<input type="checkbox">', count: 1 },
    ],
  }, "shared-uncheck-precondition", "UNCHECK_PRECONDITION", ["S3-M23-UNCHECK-INITIALLY-UNCHECKED"]),
  plan("S3-C05-DIALOG-PRECONDITION", "docs and live both stop provoking a dialog", {
    operation: "edit-set", edits: [
      { target: "docs/browser-testing.md", before: "confirm('continue?')", after: "true /* no dialog */", count: 1 },
      { target: "spec-browser/examples/dismiss-dialog-public.spec.civet", before: "confirm('continue?')", after: "true /* no dialog */", count: 1 },
    ],
  }, "shared-dialog-precondition", "DIALOG_PRECONDITION", ["S3-M24-DISMISS-WITHOUT-DIALOG"]),
  plan("S3-C06-DOWNLOAD-PREBOUND", "docs and live both prebind the download reference", {
    operation: "edit-set", edits: [
      { target: "docs/browser-testing.md", before: 'report := download_ref "report download"',
        after: 'report := download_ref "report download"\n  # prebind_download', count: 1 },
      { target: "spec-browser/examples/capture-download-public.spec.civet", before: 'report := download_ref "report download"',
        after: 'report := download_ref "report download"\n  # prebind_download', count: 1 },
    ],
  }, "shared-download-prebound", "DOWNLOAD_PRECONDITION", ["S3-M25-DOWNLOAD-PREBOUND"]),
  plan("S3-C07-ASSERTION-TYPO", "docs and live share an assertion name outside the closed union", {
    operation: "edit-set", edits: [
      { target: "docs/browser-testing.md", before: '"expected_assertion":"negative be_checked"',
        after: '"expected_assertion":"not-a-real-assertion"', count: 2 },
      { target: "spec-browser/examples/uncheck-public.spec.civet", before: '"expected_assertion":"negative be_checked"',
        after: '"expected_assertion":"not-a-real-assertion"', count: 1 },
    ],
  }, "shared-assertion-typo", "UNKNOWN_ASSERTION_KIND"),
  plan("S3-C08-COMMAND-OVERRIDE", "docs and live attempt to select an external fake command", {
    operation: "edit-set", edits: [
      { target: "docs/browser-testing.md", before: '"argv":["node","bin/civetan.mjs","{source}","-j","1","-r","json"]',
        after: '"argv":["node","/tmp/fake-runner.mjs","{source}"]', count: 6 },
      { target: "spec-browser/examples/capture-download-public.spec.civet",
        before: '"argv":["node","bin/civetan.mjs","{source}","-j","1","-r","json"]',
        after: '"argv":["node","/tmp/fake-runner.mjs","{source}"]', count: 1 },
      { target: "spec-browser/examples/dismiss-dialog-public.spec.civet",
        before: '"argv":["node","bin/civetan.mjs","{source}","-j","1","-r","json"]',
        after: '"argv":["node","/tmp/fake-runner.mjs","{source}"]', count: 1 },
      { target: "spec-browser/examples/uncheck-public.spec.civet",
        before: '"argv":["node","bin/civetan.mjs","{source}","-j","1","-r","json"]',
        after: '"argv":["node","/tmp/fake-runner.mjs","{source}"]', count: 1 },
    ],
  }, "shared-command-override", "EXECUTION_PROFILE", ["S3-N05-INERT-SNIPPET", "S3-N06-COMMAND-NOT-LAUNCHED"]),
])

export const PHASE_D_S3_REQUIRED_PLAN_IDS = freeze(PHASE_D_S3_MUTATIONS.map(({ id }) => id).sort())

export const PHASE_D_S3_SUBJECT_PATHS = freeze([
  "docs/browser-testing.md", "spec-browser/s9b.spec.civet",
  "spec-browser/examples/capture-download-public.spec.civet",
  "spec-browser/examples/dismiss-dialog-public.spec.civet",
  "spec-browser/examples/uncheck-public.spec.civet", "scripts/browser-doc-fences.mjs",
  "scripts/phase-d-acceptance.mjs", "scripts/phase-d-acceptance-schema-v2.json",
  "scripts/phase-d-s3-acceptance.mjs", "scripts/phase-d-s3-obligations.mjs",
  "bin/civetan.mjs", "package.json", "package-lock.json", "civetconfig.json",
])

const command_option = (name) => {
  const index = process.argv.indexOf(name)
  return index < 0 ? undefined : process.argv[index + 1]
}
export const phase_d_s3_evidence_status = (target_revision, options = {}) =>
  assess_phase_d_revision_evidence({
    evidence_path: options.evidence_path || fileURLToPath(
      new URL("../.build/phase-d-s3-challenge-v2.json", import.meta.url)),
    section: "phase-d-s3", target_revision,
    expected_plan_ids: PHASE_D_S3_REQUIRED_PLAN_IDS.map((id) => `${id}@challenge`),
    expected_manifest: PHASE_D_S3_MUTATIONS,
    expected_subject_paths: PHASE_D_S3_SUBJECT_PATHS,
    repository_root: options.repository_root,
  })
const phase_d_s3_status = phase_d_s3_evidence_status(
  command_option("--target") || process.env.PHASE_D_STATUS_TARGET || "HEAD")

export const PHASE_D_S3_UNVERIFIED_SCOPE = freeze([
  "execution-occurrence: whether the declared commands actually ran is not measured by this local verifier; exact-SHA CI with retained artifacts is required",
  "runtime-observation-authenticity: run IDs, timestamps, elapsed time, cwd, exit/pid observations, and per-stage result digests remain self-reported",
  "unmarked prose and blocks", "natural-language semantic equivalence", "catalog completeness",
  "common runner infallibility", "Firefox and WebKit", "environment bit-for-bit reproducibility",
])

export const PHASE_D_S3_OBLIGATIONS = freeze([
  { id: "S3-G12-DOC-ARTIFACT", claim: "the real docs marker set and byte ranges are closed",
    layers: ["normal", "challenge"], status: phase_d_s3_status.status },
  { id: "S3-G12-PROJECTION-P", claim: "listed executable scenarios agree on projection P",
    layers: ["normal", "challenge"], status: phase_d_s3_status.status },
  { id: "S3-G12-PUBLIC-COMPILE", claim: "all three exact byte ranges compile through public entries",
    layers: ["wiring", "challenge"], status: phase_d_s3_status.status },
  { id: "S3-G12-STRUCTURED-LIVE", claim: "all three exact byte ranges return the listed structured events",
    layers: ["challenge"], status: phase_d_s3_status.status },
])

export const PHASE_D_S3_STATUS_RECORD = freeze({
  ...phase_d_s3_status,
  verified_observations: [
    "three real docs byte ranges were independently extracted",
    "all projection fields then present rejected one-sided differences and omissions",
    "three separate processes produced the observed public-import Chromium structured events",
  ],
  invalidated_evidence: ["legacy 39-entry challenge", ".build/phase-d-s3-challenge.json at protocol v1"],
  blockers_closed_by_protocol_v2: ["F1 exact six-stage execution", "F2 closed execution provenance", "F3 Git-tree binding"],
  unverified_scope: PHASE_D_S3_UNVERIFIED_SCOPE,
})

export const PHASE_D_S3_STOPPING_BOUNDARY = freeze({
  C: ["real-doc marker IDs equal the closed manifest", "listed executable scenarios agree on projection P",
    "fixed profiles execute the exact extracted bytes and validate scenario-specific events"],
  T: ["OS, Git, and Node.js", "common acceptance protocol v2 runner", "fixed Civet CLI and JSON reporter",
    "Chromium and Playwright", "closed Section adapters"],
  M: PHASE_D_S3_MUTATIONS.map(({ id }) => id),
  N: ["ACCEPT-N01-PLAN-SKIPPED", "ACCEPT-N02-DUPLICATE-ID", "ACCEPT-N03-STAGE-OMITTED",
    "ACCEPT-N04-MUTATION-NOOP", "ACCEPT-N05-WITNESS-COPIED", "ACCEPT-N06-COMMAND-NOT-LAUNCHED",
    "ACCEPT-N07-RESULT-MISSING", "ACCEPT-N08-WRONG-FAILURE", "ACCEPT-N09-SIGNAL",
    "ACCEPT-N10-TIMEOUT", "ACCEPT-N11-RESTORE-OMITTED", "ACCEPT-N12-DIRTY-TREE",
    "ACCEPT-N13-COMMAND-OVERRIDE"],
  O: PHASE_D_S3_UNVERIFIED_SCOPE,
})

export const validate_phase_d_s3_ledger = (plans = PHASE_D_S3_MUTATIONS) => {
  const ids = plans.map(({ id }) => id)
  if (ids.length !== new Set(ids).size) throw new Error("duplicate Section 3 plan ID")
  if (JSON.stringify([...ids].sort()) !== JSON.stringify(PHASE_D_S3_REQUIRED_PLAN_IDS))
    throw new Error("Section 3 exact plan coverage differs")
  for (const entry of plans) {
    if (entry.acceptance_protocol_version !== PHASE_D_ACCEPTANCE_PROTOCOL_VERSION ||
        entry.mutation_recipe.recipe_id !== entry.id || !entry.semantic_witness.kind ||
        entry.expected_failure.process_exit !== 1 || entry.expected_failure.failure_set.length !== 1)
      throw new Error(`incomplete Section 3 plan ${entry.id}`)
  }
  for (const key of ["C", "T", "M", "N", "O"])
    if (!PHASE_D_S3_STOPPING_BOUNDARY[key]?.length) throw new Error(`Section 3 stopping boundary lacks ${key}`)
  if (PHASE_D_S3_OBLIGATIONS.some(({ status }) => status !== PHASE_D_S3_STATUS_RECORD.status))
    throw new Error("Section 3 obligation status differs from its evidence assessment")
  return true
}
