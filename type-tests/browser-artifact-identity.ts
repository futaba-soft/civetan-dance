import {
  baseline_artifact_identity,
  execution_attempt_identity,
  logical_case_identity,
  produced_artifact_identity,
  type BaselineArtifactIdentity,
  type ExecutionAttemptIdentity,
  type LogicalCaseIdentity,
  type ProducedArtifactIdentity,
} from '../dist/browser-artifact-identity.js';

const logical = logical_case_identity({
  declaration_path: 'spec/checkout.spec.civet',
  structural_ordinals: [2, 0, 3],
  case_ordinal: 1,
});
const execution = execution_attempt_identity({
  run_instance: 'run-a', logical_case: logical, attempt_ordinal: 0,
});
const baseline: BaselineArtifactIdentity = baseline_artifact_identity(logical);
const produced: ProducedArtifactIdentity = produced_artifact_identity(logical, execution);
void baseline; void produced;

// @ts-expect-error logical and execution identities have distinct private brands
const logicalFromExecution: LogicalCaseIdentity = execution;
// @ts-expect-error logical and execution identities have distinct private brands
const executionFromLogical: ExecutionAttemptIdentity = logical;
// @ts-expect-error baselines are selected only by logical case identity
baseline_artifact_identity(execution);
// @ts-expect-error produced artifacts require an execution identity as well as logical identity
produced_artifact_identity(logical);
// @ts-expect-error the second produced-artifact role cannot receive another logical identity
produced_artifact_identity(logical, logical);
void logicalFromExecution; void executionFromLogical;
