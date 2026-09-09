export interface ContentBuildState {
  readonly version: 2
  readonly inputs: string
  readonly outputs: readonly {
    readonly path: string
    readonly kind: "regular-file" | "non-regular"
    readonly mode: number
    readonly hash: string
  }[]
}

export function build_input_files(): readonly string[]

export function content_build_state(options: {
  root: string
  inputs: readonly string[]
  out: string
  outputs: readonly string[]
  salt: string
}): ContentBuildState

export function build_tree_drift(
  fresh_root: string, shipped_root: string
): string | undefined
