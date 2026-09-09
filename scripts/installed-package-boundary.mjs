import { createHash } from "node:crypto"
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs"
import { isAbsolute, join, relative, sep } from "node:path"

const outside = (root, path) => {
  const from_root = relative(root, path)
  return from_root === ".." || from_root.startsWith(`..${sep}`) || isAbsolute(from_root)
}
const rejected = (reason) => ({ ok: false, reason: `installed boundary violation: ${reason}` })

const symlink_component = (root, target) => {
  if (outside(root, target)) return target
  const path_from_root = relative(root, target)
  let at = root
  for (const component of path_from_root.split(sep).filter(Boolean)) {
    at = join(at, component)
    if (lstatSync(at).isSymbolicLink()) return at
  }
}

const package_manifest = (root) => {
  const entries = []
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      const kind = lstatSync(path)
      if (kind.isSymbolicLink()) throw new Error(`symlink ${relative(root, path)}`)
      if (kind.isDirectory()) visit(path)
      else if (kind.isFile()) entries.push({
        path: relative(root, path),
        hash: createHash("sha256").update(readFileSync(path)).digest("hex"),
      })
      else throw new Error(`non-regular entry ${relative(root, path)}`)
    }
  }
  visit(root)
  return entries.sort((a, b) => a.path.localeCompare(b.path))
}

// Checks the logical install before realpath can redefine a repository symlink as the package
// root, then binds the physical tree and resolved entries to the extracted tarball bytes.
export const installed_package_boundary = ({ consumer, installed, resolved, expected_package }) => {
  try {
    const installed_kind = lstatSync(installed)
    if (installed_kind.isSymbolicLink()) return rejected("package root is a symlink")
    if (!installed_kind.isDirectory()) return rejected("package root is not a directory")
    const linked_install_component = symlink_component(consumer, installed)
    if (linked_install_component)
      return rejected(`symlink in consumer package path: ${linked_install_component}`)

    const physical_consumer = realpathSync(consumer)
    const physical_installed = realpathSync(installed)
    if (outside(physical_consumer, physical_installed))
      return rejected(`physical package root escaped consumer: ${physical_installed}`)

    for (const [kind, path] of Object.entries(resolved)) {
      const physical = realpathSync(path)
      if (outside(physical_installed, physical))
        return rejected(`${kind} resolved outside physical package root: ${physical}`)
      const linked = symlink_component(installed, path)
      if (linked) return rejected(`${kind} crosses symlink component: ${linked}`)
    }

    const installed_manifest = package_manifest(installed)
    if (expected_package) {
      const expected_manifest = package_manifest(expected_package)
      if (JSON.stringify(installed_manifest) !== JSON.stringify(expected_manifest)) {
        const installed_paths = installed_manifest.map((entry) => entry.path)
        const expected_paths = expected_manifest.map((entry) => entry.path)
        const changed = expected_manifest.filter((entry) =>
          installed_manifest.find((actual) => actual.path === entry.path)?.hash !== entry.hash)
          .map((entry) => entry.path)
        return rejected(`installed files differ from tarball: only installed [${installed_paths.filter((path) => !expected_paths.includes(path))}], only tarball [${expected_paths.filter((path) => !installed_paths.includes(path))}], changed [${changed}]`)
      }
    }
    return { ok: true }
  } catch (error) {
    return rejected(error.message)
  }
}
