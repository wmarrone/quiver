import { RestoreDBClusterToPointInTimeCommand } from '@aws-sdk/client-rds'
import { describe, expect, it } from 'vitest'
import { fixtureAudit, fixtureClients, runWritableFixture } from './pipelineFixture.js'
import { evaluatePin } from './pin/pinCheck.js'
import {
  FIXTURE_COMMIT,
  FIXTURE_DIGEST,
  FIXTURE_TAG,
  fixtureSteadyText,
} from './pin/deployedReleaseFixture.js'

function events(): unknown[] {
  return fixtureAudit.map((entry) => entry.line.event)
}

describe('pin and addendum refusals (QVR-151 AC 30)', () => {
  it('writes only run.final when the addendum refuses, and run.check plus run.final when only the pin refuses', async () => {
    await expect(
      runWritableFixture(undefined, undefined, { addendumPin: '0'.repeat(64) }),
    ).rejects.toThrow(/addendum/)
    expect(events()).toEqual(['run.final'])
    expect(fixtureAudit[0]?.line).toMatchObject({ outcome: 'failed', reason: 'addendum_refused' })
    expect(fixtureClients.rds?.commandCalls(RestoreDBClusterToPointInTimeCommand)).toHaveLength(0)

    fixtureAudit.length = 0
    await expect(runWritableFixture(undefined, undefined, { refusePin: true })).rejects.toThrow(
      /pin_missing/,
    )
    expect(events()).toEqual(['run.check', 'run.final'])
    expect(fixtureAudit[0]?.line).toMatchObject({
      event: 'run.check',
      reason: 'pin_missing',
      digest: 'unreadable',
    })
    expect(fixtureAudit[1]?.line).toMatchObject({
      event: 'run.final',
      reason: 'pin_missing',
      digest: 'unreadable',
      task_id: fixtureAudit[0]?.line.task_id,
    })
    expect(fixtureClients.rds?.commandCalls(RestoreDBClusterToPointInTimeCommand)).toHaveLength(0)
  })

  it('records lookup_failed when the pin read throws and does not clone', async () => {
    await expect(
      runWritableFixture(undefined, undefined, { resolvePinThrow: true }),
    ).rejects.toThrow(/lookup_failed/)
    expect(events()).toEqual(['run.check', 'run.final'])
    expect(fixtureAudit[0]?.line).toMatchObject({ event: 'run.check', reason: 'lookup_failed' })
    expect(fixtureClients.rds?.commandCalls(RestoreDBClusterToPointInTimeCommand)).toHaveLength(0)
  })

  it('refuses image_not_pinned and api_deploying without a clone', async () => {
    const image = `registry.example/quiver-sanitize@${FIXTURE_DIGEST}`
    const pinned = evaluatePin({
      describedRevision: '12',
      describedImage: image,
      parameterText: fixtureSteadyText(),
      imageTags: [`pinned-${FIXTURE_COMMIT}`, FIXTURE_TAG],
      imageLookup: 'found',
      task: {
        family: 'quiver-sanitize',
        revision: '12',
        image: `registry.example/quiver-sanitize@sha256:${'e'.repeat(64)}`,
        imageId: `sha256:${'d'.repeat(64)}`,
      },
    })
    expect(pinned.reason).toBe('image_not_pinned')
    fixtureAudit.length = 0
    await expect(runWritableFixture(undefined, undefined, { pinDecision: pinned })).rejects.toThrow(
      /image_not_pinned/,
    )
    expect(events()).toEqual(['run.check', 'run.final'])
    expect(fixtureClients.rds?.commandCalls(RestoreDBClusterToPointInTimeCommand)).toHaveLength(0)

    const deploying = evaluatePin({
      describedRevision: '12',
      describedImage: image,
      parameterText: fixtureSteadyText('deploying'),
      imageTags: [`pinned-${FIXTURE_COMMIT}`, FIXTURE_TAG],
      imageLookup: 'found',
    })
    fixtureAudit.length = 0
    await expect(
      runWritableFixture(undefined, undefined, { pinDecision: deploying }),
    ).rejects.toThrow(/api_deploying/)
    expect(events()).toEqual(['run.check', 'run.final'])
    expect(fixtureClients.rds?.commandCalls(RestoreDBClusterToPointInTimeCommand)).toHaveLength(0)
  })

  it('stores a run-id tag that fails the pattern as malformed and never raw', async () => {
    const raw = 'not a run id'
    fixtureAudit.length = 0
    await expect(runWritableFixture(undefined, undefined, { runIdTag: raw })).rejects.toThrow(
      /run_id_mismatch/,
    )
    const line = JSON.stringify(fixtureAudit)
    expect(line).not.toContain(raw)
    expect(fixtureAudit[0]?.line).toMatchObject({ event: 'run.check', run_id_tag: 'malformed' })
    expect(fixtureAudit[1]?.line).toMatchObject({
      event: 'run.final',
      task_id: fixtureAudit[0]?.line.task_id,
      digest: fixtureAudit[0]?.line.digest,
    })
  })
})
