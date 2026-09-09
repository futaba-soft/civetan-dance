export interface ContentBuildState {
  readonly version: 1
  readonly inputs: string
  readonly outputs: readonly { readonly path: string; readonly hash: string }[]
}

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
