export const ACCEPTANCE_PROTOCOL_VERSION: 2
export const ACCEPTANCE_SCHEMA: Readonly<Record<string, unknown>>
export const REQUIRED_SIX_STAGES: readonly string[]
export class AcceptanceHarnessFailure extends Error {
  readonly code: string
  readonly detail: Readonly<Record<string, unknown>>
}
export function validate_exact_coverage(required: readonly string[], results: readonly Readonly<Record<string, unknown>>[]): true
export function apply_mutation(root: string, recipe: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>>
export function restore_mutation(root: string, mutation: Readonly<Record<string, unknown>>): readonly Readonly<Record<string, unknown>>[]
export function assess_baseline(plan: Readonly<Record<string, unknown>>, result: Readonly<Record<string, unknown>>): void
export function assess_mutant(plan: Readonly<Record<string, unknown>>, result: Readonly<Record<string, unknown>>): void
export function challenge_plan(adapter: Readonly<Record<string, unknown>>, plan: Readonly<Record<string, unknown>>,
  root: string, challenge_run_id: string): Promise<Readonly<Record<string, unknown>>>
export function git_subject_manifest(root: string, revision: string, paths: readonly string[],
  options?: Readonly<{ compare_worktree?: boolean }>): readonly Readonly<{
    path: string, mode: string, blob_oid: string, byte_length: number, sha256: string
  }>[]
export function assert_target_subjects(root: string, target: string, paths: readonly string[]): string
export function prepare_checkout(source: string, target: string, holder: string): string
export function run_prepared_child(root: string, argv: readonly string[], output?: string,
  extra_env?: Readonly<Record<string, string>>): Readonly<Record<string, unknown>>
export function run_common_negative_controls(): Promise<readonly Readonly<{ id: string, rejected_by: string }>[]>
export function run_common_acceptance(options?: Readonly<Record<string, unknown>>): Promise<unknown>
export function run_common_target_check(options?: Readonly<Record<string, unknown>>): Promise<string>
