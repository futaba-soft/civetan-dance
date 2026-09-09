export interface BrowserPhaseCManifestResult {
  readonly entries: number
  readonly contracts: number
}

export interface BrowserPhaseCManifestAuditOptions {
  readonly root?: string
  readonly manifest?: readonly unknown[]
  readonly sourceOverrides?: Readonly<Record<string, string>>
  readonly testOverrides?: Readonly<Record<string, string>>
}

export const repositoryRoot: string
export const REQUIRED_CONTRACT_VECTORS: Readonly<Record<string, readonly string[]>>
export const PRODUCTION_ENTRY_MANIFEST: readonly unknown[]
export function discoverProductionEntries(
  sources: Readonly<Record<string, string>>,
): Array<{ readonly id: string; readonly kind: string }>
export function auditBrowserPhaseCContractManifest(
  options?: BrowserPhaseCManifestAuditOptions,
): BrowserPhaseCManifestResult
