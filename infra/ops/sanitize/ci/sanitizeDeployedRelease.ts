/**
 * The deployed-release parameter. The pin job and the API job call this module.
 * Decision code imports the pin package; it does not copy those functions and
 * it does not import the AWS SDK.
 */

import { deployedReleaseText, parseDeployedRelease } from '../src/pin/deployedRelease.js'
import { steadyWriteDecision, type SteadyDeployment } from '../src/pin/steadyWrite.js'
import { promotePlan, type ExistingTag } from './sanitizeReleaseGate.js'

export interface ParameterIo {
  get(): Promise<string | null>
  put(value: string): Promise<void>
}

export type WriteResult = { ok: true; wrote: boolean } | { ok: false; reason: string }

/** Get, then put. A missing parameter or a read error puts nothing. */
export async function writeDeploying(
  io: ParameterIo,
  commit: string,
  tag: string,
): Promise<WriteResult> {
  let current: string | null
  try {
    current = await io.get()
  } catch {
    return { ok: false, reason: 'read_error' }
  }
  if (current === null) return { ok: false, reason: 'parameter_missing' }
  if (current === 'unset') {
    await io.put(deployedReleaseText('deploying', commit, tag))
    return { ok: true, wrote: true }
  }
  const parsed = parseDeployedRelease(current)
  if (!parsed) return { ok: false, reason: 'malformed' }
  if (parsed.commit === commit && parsed.tag === tag && parsed.state === 'deploying') {
    return { ok: true, wrote: false }
  }
  await io.put(deployedReleaseText('deploying', commit, tag))
  return { ok: true, wrote: true }
}

/** Steady only when the shared decision allows the deployment this job applied. */
export async function writeSteady(
  io: ParameterIo,
  commit: string,
  tag: string,
  appliedRevision: string,
  deployment: SteadyDeployment | null,
): Promise<WriteResult> {
  let current: string | null
  try {
    current = await io.get()
  } catch {
    return { ok: false, reason: 'read_error' }
  }
  const parsed = current === null ? null : parseDeployedRelease(current)
  if (!parsed || parsed.commit !== commit || parsed.tag !== tag) {
    return { ok: false, reason: 'parameter_not_steady' }
  }
  if (parsed.state === 'steady') return { ok: true, wrote: false }
  const decision = steadyWriteDecision({ releaseCommit: commit, appliedRevision, deployment })
  if (decision !== 'allow') return { ok: false, reason: 'steady_refused' }
  await io.put(deployedReleaseText('steady', commit, tag))
  return { ok: true, wrote: true }
}

export interface PinIo {
  get(): Promise<string | null | 'error'>
  existingTags(): Promise<readonly ExistingTag[]>
  createTag(tag: string): Promise<void>
  put(value: string): Promise<void>
}

/** Parameter read only. A refusal stops before any image describe or tag create. */
export function steadyReleaseDecision(
  current: string | null | 'error',
  commit: string,
  tag: string,
): { ok: true } | { ok: false; reason: string } {
  if (current === 'error') return { ok: false, reason: 'read_error' }
  if (current === null) return { ok: false, reason: 'parameter_missing' }
  if (current === 'unset') return { ok: false, reason: 'parameter_not_steady' }
  const parsed = parseDeployedRelease(current)
  if (!parsed) return { ok: false, reason: 'parameter_malformed' }
  if (parsed.state !== 'steady') return { ok: false, reason: 'parameter_not_steady' }
  if (parsed.commit !== commit) return { ok: false, reason: 'parameter_commit_differs' }
  if (parsed.tag !== tag) return { ok: false, reason: 'parameter_tag_differs' }
  return { ok: true }
}

/**
 * Read the parameter, then promote. This path never calls PutParameter.
 * A refusal makes zero image describes and zero imagetools creates.
 */
export async function pinRelease(
  io: PinIo,
  input: { commit: string; tag: string; verifiedDigest: string },
): Promise<{ ok: true; created: string[] } | { ok: false; reason: string }> {
  const decision = steadyReleaseDecision(await io.get(), input.commit, input.tag)
  if (!decision.ok) return decision
  const plan = promotePlan(input.verifiedDigest, await io.existingTags())
  if ('reason' in plan) return { ok: false, reason: plan.reason }
  for (const tag of plan.create) await io.createTag(tag)
  return { ok: true, created: plan.create }
}
