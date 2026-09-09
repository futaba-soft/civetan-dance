export interface PackedDiagnosticExpectation {
  readonly directive: number
  readonly line: number
  readonly code: number
  readonly reasons: readonly string[]
}

export interface PackedDiagnostic {
  readonly line: number
  readonly code: number
  readonly message: string
}

export function packed_diagnostic_expectations(source: string): PackedDiagnosticExpectation[]
export function packed_diagnostic_matches(
  want: PackedDiagnosticExpectation, actual: readonly PackedDiagnostic[]
): boolean
