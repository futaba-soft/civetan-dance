export const BROWSER_PACKED_POLICY = Object.freeze({
  documentedEntries: Object.freeze(["civetan-dance", "civetan-dance/browser"]),
  packageOwnedEntries: Object.freeze([
    "civetan-dance",
    "civetan-dance/browser",
    "civetan-dance/browser/globals",
    "civetan-dance/globals",
  ]),
  packageOwnedTypeTargets: Object.freeze([
    'exports:civetan-dance/browser/globals=>"./dist/browser-globals.d.ts"',
    'exports:civetan-dance/browser=>"./dist/browser-public.d.ts"',
    'exports:civetan-dance/globals=>"./dist/globals.d.ts"',
    'exports:civetan-dance=>"./dist/public.d.ts"',
    'types:civetan-dance=>"./dist/public.d.ts"',
    'typesVersions:*:civetan-dance/browser/globals=>["./dist/browser-globals.d.ts"]',
    'typesVersions:*:civetan-dance/browser=>["./dist/browser-public.d.ts"]',
    'typesVersions:*:civetan-dance/globals=>["./dist/globals.d.ts"]',
  ]),
  packageOwnedExportTargets: Object.freeze([
    'exports:civetan-dance/browser/globals:types=>"./dist/browser-globals.d.ts"',
    'exports:civetan-dance/browser:default=>"./dist/browser-public.js"',
    'exports:civetan-dance/browser:types=>"./dist/browser-public.d.ts"',
    'exports:civetan-dance/globals:types=>"./dist/globals.d.ts"',
    'exports:civetan-dance:default=>"./dist/public.js"',
    'exports:civetan-dance:types=>"./dist/public.d.ts"',
  ]),
  node10TypeOnlyDeepImport: Object.freeze({
    resolution: "may-resolve",
    support: "unsupported",
  }),
})

const package_entry = (name, entry) => entry === "." ? name : `${name}/${entry.replace(/^\.\//, "")}`

export const browser_packed_metadata_entries = (package_json) => {
  const entries = new Set()
  if (typeof package_json.types === "string") entries.add(package_json.name)
  for (const entry of Object.keys(package_json.exports || {}))
    entries.add(package_entry(package_json.name, entry))
  for (const mappings of Object.values(package_json.typesVersions || {}))
    for (const entry of Object.keys(mappings || {}))
      entries.add(package_entry(package_json.name, `./${entry}`))
  return [...entries].sort()
}

export const browser_packed_type_targets = (package_json) => {
  const targets = []
  if (typeof package_json.types === "string")
    targets.push(`types:${package_json.name}=>${JSON.stringify(package_json.types)}`)
  for (const [entry, target] of Object.entries(package_json.exports || {}))
    if (target && typeof target === "object" && Object.hasOwn(target, "types"))
      targets.push(`exports:${package_entry(package_json.name, entry)}=>${JSON.stringify(target.types)}`)
  for (const [version, mappings] of Object.entries(package_json.typesVersions || {}))
    for (const [entry, target] of Object.entries(mappings || {}))
      targets.push(`typesVersions:${version}:${package_entry(package_json.name, `./${entry}`)}=>${JSON.stringify(target)}`)
  return targets.sort()
}

export const browser_packed_export_targets = (package_json) =>
  Object.entries(package_json.exports || {}).flatMap(([entry, target]) => {
    const name = package_entry(package_json.name, entry)
    if (typeof target === "string") return [`exports:${name}:default=>${JSON.stringify(target)}`]
    if (!target || typeof target !== "object") return []
    return Object.entries(target).map(([condition, path]) =>
      `exports:${name}:${condition}=>${JSON.stringify(path)}`)
  }).sort()

export const browser_packed_readme_block = (readme) => {
  const start = "<!-- browser-package-boundary:start -->"
  const end = "<!-- browser-package-boundary:end -->"
  if (readme.split(start).length !== 2 || readme.split(end).length !== 2)
    throw new Error("[S2-F5-DOC-MARKER] README must contain exactly one browser package boundary marker pair")
  const block = readme.match(
    /<!-- browser-package-boundary:start -->\n([\s\S]*?)\n<!-- browser-package-boundary:end -->/
  )?.[1]
  if (block === undefined)
    throw new Error("[S2-F5-DOC-MARKER] README browser package boundary markers are malformed")
  return block
}

export const render_browser_packed_policy = (supported) => {
  const { documentedEntries: entries, node10TypeOnlyDeepImport: node10 } = BROWSER_PACKED_POLICY
  if (node10.resolution !== "may-resolve" || node10.support !== "unsupported")
    throw new Error("unknown node10 type-only deep-import policy")
  return `Supported Node.js versions are exactly \`${supported}\`, as declared by
\`package.json#engines\`. The documented package entry points are \`${entries[0]}\` and
\`${entries[1]}\`; use their documented global type entries only when enabling the
corresponding global API. Other package paths are unsupported implementation details.

With \`moduleResolution: node10\`, a type-only deep import may resolve even though the package
\`exports\` map does not expose it. Such deep imports remain unsupported. This is a known
limitation of that resolver mode, not an additional public entry point.`
}
