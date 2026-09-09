import type { PhaseDS2Layer } from "./phase-d-s2-obligations.mjs"

export const PHASE_D_S2_DISPATCH: readonly Readonly<{
  id: string
  layer: PhaseDS2Layer
  run(): unknown | Promise<unknown>
}>[]

export function run_phase_d_s2_acceptance(options?: Readonly<{
  layer?: PhaseDS2Layer
  id?: string
}>): Promise<Readonly<{ dispatched: number, failed: number }>>
