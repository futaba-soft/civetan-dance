export type PhaseDS2Status =
  | "specified" | "red-observed" | "green-after-fix" | "independently-challenged" | "accepted"
export type PhaseDS2Layer = "normal" | "wiring" | "challenge"

export interface PhaseDS2Obligation {
  readonly id: string
  readonly claim: string
  readonly counterimplementations: readonly string[]
  readonly setup: string
  readonly stimulus: string
  readonly observation: string
  readonly oracle: string
  readonly layers: readonly PhaseDS2Layer[]
  readonly execution: Readonly<Record<string, Readonly<{
    command: string
    exit: number
    failure_id: string
  }>>>
  readonly status: PhaseDS2Status
  readonly decision?: string
  readonly residual_risk?: string
  readonly tracking?: string
  readonly independent_review?: Readonly<{ reviewer: string, evidence: string }>
}

export const PHASE_D_S2_OBLIGATIONS: readonly PhaseDS2Obligation[]
export const PHASE_D_S2_DEFERRED_RISKS: readonly Readonly<{
  id: string
  decision: string
  risk: string
  tracking: string
}>[]
export function phase_d_s2_required_dispatches(): string[]
export function validate_phase_d_s2_registry(
  registry: readonly Readonly<{ id: string, layer: PhaseDS2Layer }>[]
): true
