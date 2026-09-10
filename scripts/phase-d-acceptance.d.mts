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
export function run_common_negative_controls(): Promise<readonly Readonly<{ id: string, rejected_by: string }>[]>
export function run_common_acceptance(options?: Readonly<Record<string, unknown>>): Promise<unknown>
