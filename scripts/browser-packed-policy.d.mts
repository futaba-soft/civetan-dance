export const BROWSER_PACKED_POLICY: Readonly<{
  documentedEntries: readonly ["civetan-dance", "civetan-dance/browser"]
  packageOwnedEntries: readonly [
    "civetan-dance", "civetan-dance/browser", "civetan-dance/browser/globals",
    "civetan-dance/globals"
  ]
  packageOwnedTypeTargets: readonly string[]
  packageOwnedExportTargets: readonly string[]
  node10TypeOnlyDeepImport: Readonly<{
    resolution: "may-resolve"
    support: "unsupported"
  }>
}>

export function browser_packed_metadata_entries(package_json: Readonly<{
  name: string
  types?: unknown
  exports?: Readonly<Record<string, unknown>>
  typesVersions?: Readonly<Record<string, Readonly<Record<string, unknown>>>>
}>): string[]

export function browser_packed_readme_block(readme: string): string
export function browser_packed_export_targets(package_json: Readonly<{
  name: string
  exports?: Readonly<Record<string, unknown>>
}>): string[]
export function browser_packed_type_targets(package_json: Readonly<{
  name: string
  types?: unknown
  exports?: Readonly<Record<string, unknown>>
  typesVersions?: Readonly<Record<string, Readonly<Record<string, unknown>>>>
}>): string[]

export function render_browser_packed_policy(supported: string): string
