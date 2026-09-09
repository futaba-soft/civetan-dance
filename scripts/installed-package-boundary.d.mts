export type InstalledPackageBoundaryResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string }

export function installed_package_boundary(options: {
  consumer: string
  installed: string
  resolved: Readonly<Record<string, string>>
  expected_package?: string
}): InstalledPackageBoundaryResult
