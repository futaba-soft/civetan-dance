export type InstalledPackageBoundaryResult =
  | { readonly ok: true, readonly observation: {
      readonly physical_consumer: string
      readonly physical_installed: string
      readonly resolved: Readonly<Record<string, string>>
      readonly installed_entries: number
      readonly expected_entries?: number
    } }
  | { readonly ok: false; readonly reason: string }

export function installed_package_boundary(options: {
  consumer: string
  installed: string
  resolved: Readonly<Record<string, string>>
  expected_package?: string
}): InstalledPackageBoundaryResult
