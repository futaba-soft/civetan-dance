import type { PhaseDS2ExecutionPlan, PhaseDS2Layer } from "./phase-d-s2-obligations.mjs"

export const PHASE_D_S2_DISPATCH: readonly Readonly<PhaseDS2ExecutionPlan>[]
export const phase_d_s2_adapter: Readonly<Record<string, unknown>>

export function run_phase_d_s2_negative_controls(): Promise<readonly Readonly<{
  id: string
  rejected_by: string
}>[]>

export function run_phase_d_s2_acceptance(options?: Readonly<{
  layer?: PhaseDS2Layer
  id?: string
  challenge?: boolean
}>): Promise<Readonly<{ dispatched: number, failed: number }>>
