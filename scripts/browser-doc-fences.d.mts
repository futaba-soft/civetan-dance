export interface BrowserDocFence {
  readonly scenario_id: string
  readonly mode: "complete"
  readonly source: string
  readonly body: string
  readonly byte_start: number
  readonly byte_end: number
  readonly projection: Readonly<Record<string, unknown>>
}

export const PHASE_D_S3_DOCUMENT: "docs/browser-testing.md"
export const PHASE_D_S3_IDS: readonly string[]
export const PHASE_D_S3_PROJECTION_FIELDS: readonly string[]
export const PHASE_D_S3_INVENTORY: Readonly<Record<string, readonly string[]>>
export const PHASE_D_S3_CONTRACTS: Readonly<Record<string, readonly string[]>>

export function extract_browser_doc_fences(markdown: string | Buffer, options?: {
  readonly document_path?: string
}): readonly BrowserDocFence[]

export function enumerate_browser_doc_fences(options?: { readonly root?: string }): readonly BrowserDocFence[]
export function extract_live_projection(source: string, options?: {
  readonly source_path?: string
}): Readonly<Record<string, unknown>>
export function normalize_complete_source(value: string): string
export function validate_listed_source_semantics(fence: BrowserDocFence, source?: string): true
export function compare_browser_doc_fences_to_live(fences: readonly BrowserDocFence[], options?: {
  readonly root?: string
  readonly source_overrides?: Readonly<Record<string, string>>
}): readonly Readonly<Record<string, unknown>>[]
export function typecheck_browser_doc_fences(fences?: readonly BrowserDocFence[], options?: {
  readonly root?: string
}): Readonly<{ compile_roots: number, exit: number }>
export function validate_browser_doc_result(fence: BrowserDocFence, result: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>>
export function execute_browser_doc_fences(fences?: readonly BrowserDocFence[], options?: {
  readonly root?: string
}): readonly Readonly<Record<string, unknown>>[]
export function audit_phase_d_s3_content(options?: { readonly root?: string }): Readonly<Record<string, unknown>>
export function audit_browser_documentation(options?: { readonly root?: string }): Readonly<Record<string, unknown>>
