import { readdirSync, statSync } from "node:fs"
import { mkdir, rename, rm, writeFile } from "node:fs/promises"
import { createHash, randomUUID } from "node:crypto"
import { join, dirname } from "node:path"
import { case_id } from "./reporter.civet"

/**
 * Where a run keeps its memo of the failures not yet resolved, for `--failed` to replay.
 *
 * Under the project's own `node_modules`, which every project already ignores, so running
 * specs leaves nothing in the working tree for a .gitignore to learn about.
 *
 * Found by walking up from the working directory, not from where civetan is installed.
 * Under `npx` or a global install those are different places, and the memo belongs to the
 * project being tested rather than to the copy of civetan doing the testing.
 *
 * The name carries the working directory, because that is what "the last run" means here:
 * spec paths are recorded relative to it. One `node_modules` can serve several working
 * directories — a monorepo hoists every workspace to one — and a single shared name would
 * have each of them erasing the others.
 *
 * Returns undefined when there is no `node_modules` to write under. `--failed` then says
 * it has nothing to replay and runs everything, which is the same thing it says before the
 * first run.
 */
export const memo_path = (cwd) => {
  let dir = cwd
  while (true) {
    const modules = join(dir, "node_modules")
    // Asked of the directory, not of the name: a file called node_modules would otherwise
    // stop the walk short of the real one above it, and every write under it would fail.
    // throwIfNoEntry covers a missing entry and nothing else, so a symlink loop still
    // throws — and a loop on the way up is not a reason to fail before the run starts.
    let dir_here = false
    try {
      dir_here = statSync(modules, { throwIfNoEntry: false })?.isDirectory() ?? false
      // Browser artifacts use node_modules/.cache by default. A first run can therefore
      // create a nearer cache-only node_modules after MEMO was selected at startup. Do not
      // let that generated container shadow the dependency directory on the next --failed
      // run; Node resolution would also continue upward when it finds no package here.
      if (dir_here) dir_here = readdirSync(modules).some((name) => name !== ".cache")
    } catch { dir_here = false }
    if (dir_here) {
      const key = createHash("sha256").update(cwd).digest("hex").slice(0, 16)
      // Beside the compiled-spec cache rather than inside it. That one is content-keyed and
      // safe to carry between runs — docs/execution.md tells people to cache it in CI — and
      // a memo restored from another commit would replay the wrong cases.
      return join(modules, ".cache", "civetan-failed", `${key}.json`)
    }
    const parent = dirname(dir)
    if (parent === dir) return undefined
    dir = parent
  }
}

/**
 * What one run observed that the memo needs: which files it read whole, what they declared and
 * under which projects, and which cases it saw pass with everything they recorded saved.
 *
 * Made where the run happened and handed to whoever writes the memo. A worker sends it over its
 * IPC channel, which is JSON, so it holds nothing that a round trip changes: a project the run
 * gave no name is `null` here rather than `undefined`, and every case is a plain `CaseRef`.
 *
 * `broken` names the files a caller reported as errors (a file that declared nothing, say). Those
 * say nothing either way, as a file whose import failed does not.
 */
export const memo_evidence = (model, broken = []) => {
  const refused = new Set(broken)
  const owner_ids = new Set()
  for (const unsaved of model.unsaved) {
    if (unsaved.kind === "file") refused.add(unsaved.file)
    else if (unsaved.owner.kind === "case") owner_ids.add(case_id(unsaved.owner))
  }
  const files = model.inventory.files.map((entry) => {
    const coverage = model.coverage.files.find((c) => c.file === entry.file)
    return {
      file: entry.file,
      // Only a file read whole, whose projects the run settled, and that lost no save can say a
      // case is gone. Without one of these, what it no longer mentions may simply be unseen.
      settled: entry.state === "complete" && !!coverage && !refused.has(entry.file),
      declared: entry.cases.map((c) => JSON.stringify(c.path)),
      unit: (coverage?.unit ?? []).map((p) => p ?? null),
      browser: (coverage?.browser ?? []).map((p) => p ?? null),
    }
  })
  const resolved = []
  for (const record of model.owners) {
    const { owner } = record
    // Passed, and the only declaration answering to its name. Skipped, todo, blocked, and not-run
    // say nothing about a failure; neither does a pass whose records the run did not save.
    if (owner.kind !== "case" || record.outcome !== "passed" || record.ambiguous) continue
    if (refused.has(owner.file) || owner_ids.has(case_id(owner))) continue
    resolved.push(owner.project === undefined
      ? { file: owner.file, path: [...owner.path] }
      : { file: owner.file, path: [...owner.path], project: owner.project })
  }
  return { files, resolved }
}

const names = (v) => Array.isArray(v) && v.every((n) => typeof n === "string")
const projects = (v) => Array.isArray(v) && v.every((n) => n === null || typeof n === "string")
const case_ref = (c) => c && typeof c === "object" && typeof c.file === "string" && names(c.path)
  && (c.project === undefined || typeof c.project === "string")

/** Whether a worker's message is evidence as `memo_evidence` makes it. It crossed a process. */
export const is_memo_evidence = (v) =>
  !!v && typeof v === "object" && Array.isArray(v.files) && Array.isArray(v.resolved)
  && v.resolved.every(case_ref)
  && v.files.every((f) => f && typeof f === "object" && typeof f.file === "string"
    && typeof f.settled === "boolean" && names(f.declared) && projects(f.unit) && projects(f.browser))

/**
 * The memo after a run: what it held, less what the run resolved and what it confirmed is gone,
 * with what failed this time.
 *
 * Nothing leaves without evidence. A remembered case leaves when the run saw it pass, or when a
 * settled file no longer declares it and the run covered the project it was remembered under for
 * both kinds of case, since a remembered case does not say which kind it was. A file this run did
 * not read, whose import failed, or whose worker never reported, keeps everything it had; so does
 * a spec file that is not there any more, since nothing here looked for it and found it missing.
 */
export const next_memo = (previous, evidence, failures) => {
  const resolved = new Set()
  const files = new Map()
  for (const observed of evidence) {
    for (const c of observed.resolved) resolved.add(case_id(c))
    for (const f of observed.files) files.set(f.file, f)
  }
  const gone = (c) => {
    const f = files.get(c.file)
    if (!f?.settled || f.declared.includes(JSON.stringify(c.path))) return false
    const project = c.project ?? null
    return f.unit.includes(project) && f.browser.includes(project)
  }
  const next = new Map()
  for (const c of previous) {
    if (!resolved.has(case_id(c)) && !gone(c)) next.set(case_id(c), c)
  }
  for (const c of failures) next.set(case_id(c), c)
  return [...next.values()]
}

/**
 * Replace the memo whole, or leave it as it was.
 *
 * Written beside it first and renamed over it, so a write that fails part way, a full disk or a
 * killed process, leaves the previous memo readable rather than half of a new one. Failing to
 * write it is not the run's failure: the next --failed replays what the old one says.
 */
export const save_memo = async (path, memo) => {
  const tmp = `${path}.writing-${process.pid}-${randomUUID()}`
  try {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(tmp, JSON.stringify(memo, null, 2))
    await rename(tmp, path)
  } catch {
    await rm(tmp, { force: true }).catch(() => {})
  }
}
