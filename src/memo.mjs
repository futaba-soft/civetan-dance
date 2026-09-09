import { readdirSync, statSync } from "node:fs"
import { createHash } from "node:crypto"
import { join, dirname } from "node:path"

/**
 * Where a run keeps its memo of the cases that failed, for `--failed` to replay.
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
