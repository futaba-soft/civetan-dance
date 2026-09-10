#!/usr/bin/env node
import { readFileSync, realpathSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  audit_browser_documentation, execute_browser_doc_fences, typecheck_browser_doc_fences,
} from "./browser-doc-fences.mjs"
import {
  PHASE_D_S3_MUTATIONS, PHASE_D_S3_REQUIRED_PLAN_IDS, validate_phase_d_s3_ledger,
} from "./phase-d-s3-obligations.mjs"

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const text = (root, path) => readFileSync(join(root, path), "utf8")

export const PHASE_D_S3_DISPATCH = PHASE_D_S3_MUTATIONS

const semantic_witness = (plan, root) => {
  const docs = () => text(root, "docs/browser-testing.md")
  const live = (name) => text(root, `spec-browser/examples/${name}.spec.civet`)
  const kind = plan.semantic_witness.kind
  let observed
  if (kind === "marker-count-two") {
    const count = [...docs().matchAll(/^<!-- phase-d-s3 /gm)].length
    observed = { marker_count: count, forbidden_count: count === 2 }
  } else if (kind === "live-projection-drift") {
    observed = { live_other_value: live("capture-download-public").includes('"expected_value":"other.csv"') }
  } else if (kind === "required-import-omitted") {
    observed = { required_import_absent: !live("capture-download-public").includes(
      'import { after_all, describe, should, subject } from "civetan-dance"') }
  } else if (kind === "shared-uncheck-precondition") {
    observed = { docs_unchecked: docs().includes('<input type="checkbox">'),
      live_unchecked: live("uncheck-public").includes('<input type="checkbox">') }
  } else if (kind === "shared-dialog-precondition") {
    observed = { docs_no_dialog: docs().includes("true /* no dialog */"),
      live_no_dialog: live("dismiss-dialog-public").includes("true /* no dialog */") }
  } else if (kind === "shared-download-prebound") {
    observed = { docs_prebound: docs().includes("# prebind_download"),
      live_prebound: live("capture-download-public").includes("# prebind_download") }
  } else if (kind === "shared-assertion-typo") {
    observed = { docs_typo_count: docs().split("not-a-real-assertion").length - 1,
      live_typo: live("uncheck-public").includes("not-a-real-assertion") }
  } else if (kind === "shared-command-override") {
    observed = { docs_fake_count: docs().split("/tmp/fake-runner.mjs").length - 1,
      all_live_fake: ["capture-download-public", "dismiss-dialog-public", "uncheck-public"]
        .every((name) => live(name).includes("/tmp/fake-runner.mjs")) }
  } else throw Object.assign(new Error(`unknown Section 3 witness ${kind}`), { code: "WITNESS_KIND" })
  if (!Object.values(observed).every((value) => value === true || Number.isInteger(value) && value > 0))
    throw Object.assign(new Error(`${plan.id} semantic witness was not satisfied`),
      { code: "WITNESS_NOT_SATISFIED", detail: observed })
  return observed
}

const execute_protected = (plan, root) => {
  if (plan.protected_profile !== "phase-d-s3-full-v1")
    throw Object.assign(new Error(`unknown protected profile ${plan.protected_profile}`), { code: "UNKNOWN_PROFILE" })
  const audit = audit_browser_documentation({ root })
  const typecheck = typecheck_browser_doc_fences(undefined, { root })
  const execution = execute_browser_doc_fences(undefined, { root })
  return { audit, typecheck, execution }
}

const run_layer = (layer, root = ROOT) => {
  if (layer === "normal") return audit_browser_documentation({ root })
  if (layer === "wiring") return typecheck_browser_doc_fences(undefined, { root })
  if (layer === "execution") return execute_browser_doc_fences(undefined, { root })
  throw Object.assign(new Error(`unknown Section 3 layer ${layer}`), { code: "UNKNOWN_LAYER" })
}

export const phase_d_s3_adapter = Object.freeze({
  section: "phase-d-s3", plans: PHASE_D_S3_DISPATCH, required_plan_ids: PHASE_D_S3_REQUIRED_PLAN_IDS,
  validate: validate_phase_d_s3_ledger, execute_protected, semantic_witness, run_layer,
  subject_paths: Object.freeze([
    "docs/browser-testing.md", "spec-browser/s9b.spec.civet",
    "spec-browser/examples/capture-download-public.spec.civet",
    "spec-browser/examples/dismiss-dialog-public.spec.civet",
    "spec-browser/examples/uncheck-public.spec.civet", "scripts/browser-doc-fences.mjs",
    "scripts/phase-d-acceptance.mjs", "scripts/phase-d-acceptance-schema-v2.json",
    "scripts/phase-d-s3-acceptance.mjs", "scripts/phase-d-s3-obligations.mjs",
    "bin/civetan.mjs", "package.json", "package-lock.json", "civetconfig.json",
  ]),
})

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.stderr.write("Section-specific acceptance entry points are disabled; use scripts/phase-d-acceptance.mjs --section phase-d-s3\n")
  process.exitCode = 2
}
