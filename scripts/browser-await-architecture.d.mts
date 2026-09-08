export interface BrowserAwaitFinding {
  readonly file: string
  readonly line: number
  readonly column: number
  readonly message: string
}

export const CANONICAL_INTERFACES: ReadonlySet<string>
export const CANONICAL_AWAITABLE_METHODS: Readonly<
  Record<string, ReadonlySet<string>>
>

export function list_browser_architecture_waivers(): Array<{
  readonly file: string
  readonly line: number
  readonly reason: string
}>

export function inspect_browser_await_files(
  files: readonly string[],
): BrowserAwaitFinding[]

export function inspect_browser_production_architecture(): BrowserAwaitFinding[]
export function inspect_browser_production_architecture(options: {
  readonly injection: {
    readonly file: string
    readonly after: string
    readonly code: string
  }
}): BrowserAwaitFinding[]
