/**
 * Whether a release may write `steady`. Pure. The caller (QVR-146) owns the
 * parameter write. This function never creates the parameter and never calls AWS.
 */
export interface SteadyDeployment {
  status: string
  rollout: string
  taskDefinition: string
  /** `QUIVER_COMMIT_SHA` on that task definition. */
  quiverCommitSha: string
}

export interface SteadyWriteInput {
  releaseCommit: string
  appliedRevision: string
  /** The one deployment this job just applied. Null when the count is not one. */
  deployment: SteadyDeployment | null
}

export function steadyWriteDecision(input: SteadyWriteInput): 'allow' | 'refuse' {
  const deployment = input.deployment
  if (deployment === null) return 'refuse'
  if (deployment.status !== 'PRIMARY') return 'refuse'
  if (deployment.rollout !== 'COMPLETED') return 'refuse'
  if (deployment.taskDefinition !== input.appliedRevision) return 'refuse'
  if (deployment.quiverCommitSha !== input.releaseCommit) return 'refuse'
  return 'allow'
}
