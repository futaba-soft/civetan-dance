import { readFileSync, readdirSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
export const repositoryRoot = resolve(here, "..")

export const REQUIRED_CONTRACT_VECTORS = Object.freeze({
  sink: Object.freeze(["foreign-receipt", "one-shot", "duplicate-destination"]),
  collector: Object.freeze(["owned-leaf", "closed-outcomes", "final-retention"]),
  writer: Object.freeze(["poison-snapshot", "canonical-coherence", "rejected-attempt", "closed-coherence", "backend-unavailable", "backend-diagnostic", "status-coherence"]),
})

const registrations = (spec, titles) => Object.freeze(
  Object.entries(titles).map(([vector, title]) => Object.freeze({ vector, spec, title })),
)

const sinkContracts = registrations(
  "spec/browser-phase-c-artifact-sink.spec.civet",
  {
    "foreign-receipt": "rejects a genuine foreign receipt and consumes a local receipt exactly once",
    "one-shot": "issues only a completed physically rechecked sink receipt",
    "duplicate-destination": "rejects duplicate reservation and permits exactly one exclusive publish",
  },
)

const collectorContracts = Object.freeze([
  {
    vector: "owned-leaf", spec: "spec/browser-phase-c-finalization.spec.civet",
    title: "propagates the pending leaf as owned cleanup and poisons the run",
  },
  {
    vector: "closed-outcomes", spec: "spec/browser-phase-c-finalization.spec.civet",
    title: "returns every closed state with an independent budget and preserves later work",
  },
  {
    vector: "final-retention", spec: "spec/browser-phase-c-finalization.spec.civet",
    title: "keeps truthful pre-close outcomes and retains trace exactly once after final verdict",
  },
].map(Object.freeze))

const writerContracts = Object.freeze([
  {
    vector: "poison-snapshot", spec: "spec/browser-composition.spec.civet",
    title: "projects the latched run poison into the lifecycle report",
  },
  {
    vector: "canonical-coherence", spec: "spec/browser-composition.spec.civet",
    title: "rejects a contradictory canonical pass and retains diagnostic operands",
  },
  {
    vector: "rejected-attempt", spec: "spec/browser-composition.spec.civet",
    title: "still emits a schema-2 failed attempt with its structured stage",
  },
  {
    vector: "closed-coherence", spec: "spec/browser-report-contract.spec.civet",
    title: "rejects phase, prose, diff, action-comparison, collector, group, and armed contradictions",
  },
  {
    vector: "backend-unavailable", spec: "spec/browser-verdict-basis.spec.civet",
    title: "accepts backend success without an actual operand",
  },
  {
    vector: "backend-diagnostic", spec: "spec/browser-verdict-basis.spec.civet",
    title: "accepts backend failure whose diagnostic matches canonical text",
  },
  {
    vector: "status-coherence", spec: "spec/browser-verdict-basis.spec.civet",
    title: "rejects failed steps inside a passed result",
  },
].map(Object.freeze))

/** Every discovered production entry must appear here with the complete kind-specific suite. */
export const PRODUCTION_ENTRY_MANIFEST = Object.freeze([
  Object.freeze({
    id: "src/browser-driver.civet#create_browser_artifact_sink", kind: "sink",
    probe: "create_browser_artifact_sink",
    contracts: sinkContracts,
  }),
  Object.freeze({
    id: "src/browser-driver.civet#create_attempt_artifact_sink", kind: "sink",
    probe: "create_attempt_artifact_sink",
    contracts: sinkContracts,
  }),
  Object.freeze({
    id: "src/browser-fake.civet#collect_artifacts", kind: "collector",
    probe: "create_fake_browser_driver", contracts: collectorContracts,
  }),
  Object.freeze({
    id: "src/browser-playwright.civet#collect_artifacts", kind: "collector",
    probe: "create_playwright_run_driver", contracts: collectorContracts,
  }),
  Object.freeze({
    id: "src/browser-report-contract.civet#finalize_browser_report_v2", kind: "writer",
    probe: "finalize_browser_report_v2", contracts: writerContracts,
  }),
  Object.freeze({
    id: "src/browser-report-projection.civet#project_browser_report", kind: "writer",
    probe: "project_browser_report", contracts: writerContracts,
  }),
  Object.freeze({
    id: "src/browser-report-projection.civet#merge_browser_reports", kind: "writer",
    probe: "merge_browser_reports", contracts: writerContracts,
  }),
])

const sourceFiles = (root) => readdirSync(join(root, "src"), { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".civet"))
  .map((entry) => `src/${entry.name}`)

export const discoverProductionEntries = (sources) => {
  const found = []
  for (const [file, text] of Object.entries(sources)) {
    for (const match of text.matchAll(/export\s+(create_(?:browser|attempt)_artifact_sink)\s*:=/g)) {
      found.push({ id: `${file}#${match[1]}`, kind: "sink" })
    }
    const collectors = [...text.matchAll(/collect_artifacts\s*(?::|:=)\s*async\b/g)]
    for (const [index] of collectors.entries()) {
      const suffix = index === 0 ? "" : `[${index + 1}]`
      found.push({ id: `${file}#collect_artifacts${suffix}`, kind: "collector" })
    }
    for (const match of text.matchAll(/export\s+((?:finalize|project|merge)_browser_reports?(?:_v\d+)?)\s*:=/g)) {
      found.push({ id: `${file}#${match[1]}`, kind: "writer" })
    }
  }
  return found.sort((left, right) => left.id.localeCompare(right.id))
}

const quoted = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

export const auditBrowserPhaseCContractManifest = ({
  root = repositoryRoot,
  manifest = PRODUCTION_ENTRY_MANIFEST,
  sourceOverrides = {},
  testOverrides = {},
} = {}) => {
  const sources = Object.fromEntries(sourceFiles(root).map((file) => [
    file, readFileSync(join(root, file), "utf8"),
  ]))
  Object.assign(sources, sourceOverrides)
  const discovered = discoverProductionEntries(sources)
  const declared = [...manifest].map(({ id, kind }) => ({ id, kind }))
    .sort((left, right) => left.id.localeCompare(right.id))
  if (JSON.stringify(discovered) !== JSON.stringify(declared)) {
    throw new Error(`browser production entry manifest mismatch\ndiscovered: ${JSON.stringify(discovered)}\ndeclared: ${JSON.stringify(declared)}`)
  }

  for (const entry of manifest) {
    const required = REQUIRED_CONTRACT_VECTORS[entry.kind]
    const registered = entry.contracts.map((contract) => contract.vector).sort()
    if (JSON.stringify([...required].sort()) !== JSON.stringify(registered)) {
      throw new Error(`${entry.id} does not register the complete ${entry.kind} contract suite`)
    }
    const probeSpec = "spec/browser-phase-c-contract-manifest.spec.civet"
    const probeText = testOverrides[probeSpec] ?? readFileSync(join(root, probeSpec), "utf8")
    if (!probeText.includes(entry.probe) || !/\bit\s+["']constructs every declared production entry adapter["']/.test(probeText)) {
      throw new Error(`${entry.id} has no executable production adapter probe`)
    }
    for (const contract of entry.contracts) {
      const text = testOverrides[contract.spec] ?? readFileSync(join(root, contract.spec), "utf8")
      const executable = new RegExp(`\\bit\\s+["']${quoted(contract.title)}["']`).test(text)
      if (!executable) {
        throw new Error(`${entry.id} ${contract.vector} has no executable contract registration in ${contract.spec}`)
      }
    }
  }
  return Object.freeze({ entries: discovered.length, contracts: manifest.reduce(
    (total, entry) => total + entry.contracts.length, 0,
  ) })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = auditBrowserPhaseCContractManifest()
  process.stdout.write(`browser Phase C manifest: ${result.entries} entries / ${result.contracts} executable registrations\n`)
}
