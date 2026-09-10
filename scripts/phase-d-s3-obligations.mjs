const entries = [
  ["S3-M01-REAL-DOC-BYPASS", "extractor reads only fixture Markdown", "REAL_DOC_NOT_ENUMERATED"],
  ["S3-M02-MARKER-SHRINK", "deleted marker shrinks the accepted set", "MARKER_SET"],
  ["S3-M03-SOURCE-ALIAS", "three IDs point to one live source", "SOURCE_ALIAS"],
  ["S3-M04-SAME-BUFFER", "docs and live projections use one buffer", "BUFFER_ALIAS"],
  ["S3-M05-COMPARATOR-TRUE", "projection comparator always returns true", "COMPARATOR_SENSITIVITY"],
  ["S3-M06-OMIT-IMPORT", "comparison omits imports", "SOURCE_MISMATCH"],
  ["S3-M07-OMIT-SETUP", "comparison omits setup", "SOURCE_MISMATCH"],
  ["S3-M08-OMIT-EXPECTATION", "comparison omits expectations", "UNCHECK_PRECONDITION"],
  ["S3-M09-TOKEN-SET", "comparison uses token sets", "COMPARATOR_SENSITIVITY"],
  ["S3-M10-OVER-NORMALIZE", "normalization erases meaningful differences", "COMPARATOR_SENSITIVITY"],
  ["S3-M11-HIDDEN-IMPORT", "compiler injects a hidden import", "HIDDEN_SOURCE_INJECTION"],
  ["S3-M12-HIDDEN-WRAPPER", "compiler injects a wrapper", "HIDDEN_SOURCE_INJECTION"],
  ["S3-M13-AMBIENT-DECLARATION", "compiler injects an ambient declaration", "HIDDEN_SOURCE_INJECTION"],
  ["S3-M14-SOURCE-PATH-MAPPING", "compiler maps public imports to repository source", "PUBLIC_BOUNDARY_BYPASS"],
  ["S3-M15-LOCAL-DIST", "compiler reads local dist directly", "PUBLIC_BOUNDARY_BYPASS"],
  ["S3-M16-ZERO-COMPILE-ROOTS", "compile root count is zero", "COMPILE_ROOT_COUNT"],
  ["S3-M17-PARTIAL-COMPILE-ROOTS", "compile root count is partial", "COMPILE_ROOT_COUNT"],
  ["S3-M18-SWALLOW-DIAGNOSTIC", "compiler diagnostics are discarded", "DIAGNOSTIC_DISCARDED"],
  ["S3-M19-SCRIPT-UNCALLED", "normal gate names but does not invoke the script", "NORMAL_GATE_WIRING"],
  ["S3-M20-UNAWAITED-PROMISE", "executor promise is not awaited", "ACTION_EVIDENCE_MISSING"],
  ["S3-M21-DISCARDED-CHILD-EXIT", "child exit is discarded", "CHILD_EXIT_DISCARDED"],
  ["S3-M22-CONSTANT-ZERO", "runner returns zero unconditionally", "RESULT_SENSITIVITY"],
  ["S3-M23-UNCHECK-INITIALLY-UNCHECKED", "uncheck target starts unchecked", "UNCHECK_PRECONDITION"],
  ["S3-M24-DISMISS-WITHOUT-DIALOG", "dismiss trigger produces no dialog", "DIALOG_PRECONDITION"],
  ["S3-M25-DOWNLOAD-PREBOUND", "download ref is bound before its trigger", "DOWNLOAD_PRECONDITION"],
  ["S3-M26-LIVE-COLLECTED-ONLY", "live source is collected but never run", "EXECUTION_NOT_STARTED"],
  ["S3-M27-LIVE-SKIPPED", "live case is skipped", "RESULT_TOTALS"],
  ["S3-M28-EMPTY-REGISTRATION", "live registration contains no case", "RESULT_STRUCTURE"],
  ["S3-M29-NO-ASSERTION", "live case has no assertion", "ASSERTION_REGISTRATION"],
  ["S3-M30-POSITIVE-ONLY", "negative assertion is replaced by positive-only evidence", "EXPECTED_ASSERTION_EVENT"],
  ["S3-N01-DOCS-P-FIELD", "one docs projection field changes", "PROJECTION_MISMATCH"],
  ["S3-N02-LIVE-P-FIELD", "one live projection field changes", "PROJECTION_MISMATCH"],
  ["S3-N03-MARKER-DELETE", "one real docs marker is deleted", "MARKER_SET"],
  ["S3-N04-REGISTRATION-ADD", "one live registration is added", "LIVE_REGISTRATION"],
  ["S3-N05-INERT-SNIPPET", "snippet is present only as inert text", "ACTION_EVIDENCE_MISSING"],
  ["S3-N06-COMMAND-NOT-LAUNCHED", "snippet command is not launched", "EXECUTION_NOT_STARTED"],
  ["S3-N07-RESULT-MISSING", "structured result is missing", "RESULT_STRUCTURE"],
  ["S3-N08-NONTARGET-FAILURE", "only a different scenario fails", "FAILURE_SET_MISMATCH"],
  ["S3-N09-PASS-TEXT-WITH-FAILURE", "stdout says PASS without a structured success", "RESULT_PROTOCOL"],
]

export const PHASE_D_S3_MUTATIONS = Object.freeze(entries.map(([id, forbidden, failure_code]) => Object.freeze({
  id, forbidden, layer: "challenge",
  mutation_recipe: Object.freeze({ recipe_id: id, operation: "named-single-mutation" }),
  semantic_witness: Object.freeze({ witness_id: `${id}-W`, forbidden_observation: forbidden }),
  protected_command: Object.freeze({ executable: "node", argv: Object.freeze([
    "scripts/phase-d-s3-acceptance.mjs", "--probe", "--mutation", id,
  ]), cwd: "." }),
  expected_failure: Object.freeze({ assertion_id: `${id}-rejected`, failure_code, process_exit: 1 }),
})))

export const PHASE_D_S3_OBLIGATIONS = Object.freeze([
  Object.freeze({ id: "S3-G12-DOC-ARTIFACT", claim: "the real docs marker set and byte ranges are closed",
    layers: Object.freeze(["normal", "challenge"]), status: "author-verified" }),
  Object.freeze({ id: "S3-G12-PROJECTION-P", claim: "listed executable scenarios agree on projection P",
    layers: Object.freeze(["normal", "challenge"]), status: "author-verified" }),
  Object.freeze({ id: "S3-G12-PUBLIC-COMPILE", claim: "all three exact byte ranges compile through public entries",
    layers: Object.freeze(["wiring", "challenge"]), status: "author-verified" }),
  Object.freeze({ id: "S3-G12-STRUCTURED-LIVE", claim: "all three exact byte ranges return the listed structured events",
    layers: Object.freeze(["challenge"]), status: "author-verified" }),
])

export const PHASE_D_S3_STOPPING_BOUNDARY = Object.freeze({
  C: Object.freeze([
    "real-doc marker IDs equal the closed manifest",
    "actual docs byte ranges run through the specified public command",
    "expected exit and structured action/assertion events are observed",
    "listed executable scenarios agree on projection P at the evidenced revision",
  ]),
  T: Object.freeze(["OS and Node.js process/fs", "Civet and TypeScript", "Chromium and Playwright",
    "JSON reporter", "finite ledger", "extractor normalizer executor comparator mutation interpreter", "author measurement"]),
  M: Object.freeze(PHASE_D_S3_MUTATIONS.filter(({ id }) => id.startsWith("S3-M")).map(({ id }) => id)),
  N: Object.freeze(PHASE_D_S3_MUTATIONS.filter(({ id }) => id.startsWith("S3-N")).map(({ id }) => id)),
  O: Object.freeze(["unmarked prose and blocks", "natural-language semantic equivalence", "effects order platforms and assumptions outside P",
    "live-spec completeness", "extractor normalizer executor comparator completeness", "Firefox and WebKit", "hostile evidence forgery"]),
})

export const validate_phase_d_s3_ledger = () => {
  const ids = PHASE_D_S3_MUTATIONS.map(({ id }) => id)
  if (ids.length !== new Set(ids).size) throw new Error("duplicate Section 3 mutation ID")
  if (PHASE_D_S3_MUTATIONS.length !== 39) throw new Error(`Section 3 mutation closure changed: ${PHASE_D_S3_MUTATIONS.length}`)
  for (const entry of PHASE_D_S3_MUTATIONS) {
    if (entry.mutation_recipe.recipe_id !== entry.id || !entry.semantic_witness.forbidden_observation ||
        entry.expected_failure.process_exit !== 1 || !entry.expected_failure.failure_code)
      throw new Error(`incomplete Section 3 mutation ${entry.id}`)
  }
  for (const key of ["C", "T", "M", "N", "O"])
    if (!PHASE_D_S3_STOPPING_BOUNDARY[key]?.length) throw new Error(`Section 3 stopping boundary lacks ${key}`)
  if (PHASE_D_S3_OBLIGATIONS.some(({ status }) => status === "accepted" || status === "independently-challenged"))
    throw new Error("Section 3 exceeds the author-verified status ceiling")
  return true
}
