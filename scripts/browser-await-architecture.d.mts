export interface BrowserAwaitFinding {
  readonly file: string
  readonly line: number
  readonly column: number
  readonly message: string
}

export function inspect_browser_await_files(
  files: readonly string[],
): BrowserAwaitFinding[]

export function inspect_browser_production_architecture(): BrowserAwaitFinding[]
