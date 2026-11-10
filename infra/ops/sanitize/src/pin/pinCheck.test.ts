import { describe, expect, it } from 'vitest'
import {
  fixtureSteadyText,
  FIXTURE_COMMIT,
  FIXTURE_DIGEST,
  FIXTURE_TAG,
} from './deployedReleaseFixture.js'
import { parseDeployedRelease } from './deployedRelease.js'
import { evaluatePin, type TaskPinView } from './pinCheck.js'
import { assertKnownReason, comparedOf, formatWord, PIN_REASONS } from './reasons.js'
import { steadyWriteDecision } from './steadyWrite.js'
import { BOOTSTRAP_TAG, RUN_FAMILY, SENTINEL_DIGEST } from './targets.js'

const DIGEST = FIXTURE_DIGEST
const IMAGE = `registry.example/${'quiver-sanitize'}@${DIGEST}`
const OTHER = `sha256:${'c'.repeat(64)}`
const INDEX_ID = `sha256:${'d'.repeat(64)}`

function allowInput(over: Record<string, unknown> = {}) {
  return {
    describedRevision: '12',
    describedImage: IMAGE,
    parameterText: fixtureSteadyText(),
    imageTags: [`pinned-${FIXTURE_COMMIT}`, FIXTURE_TAG, 'other'],
    imageLookup: 'found' as const,
    ...over,
  }
}

function task(over: Partial<TaskPinView> = {}): TaskPinView {
  return {
    family: RUN_FAMILY,
    revision: '12',
    image: IMAGE,
    imageId: INDEX_ID,
    ...over,
  }
}

describe('evaluatePin', () => {
  it('allows a digest whose tags are the deployed commit and the v tag', () => {
    const decision = evaluatePin(allowInput())
    expect(decision.outcome).toBe('allowed')
    expect(decision.familyRevision).toBe('quiver-sanitize:12')
    expect(decision.digest).toBe(DIGEST)
    expect(decision.compared.deployed_commit).toBe(FIXTURE_COMMIT)
    expect(decision.compared.pinned_commit).toBe(FIXTURE_COMMIT)
    expect(decision.compared.release_tag).toBe(FIXTURE_TAG)
  })

  it('allows a task whose ImageID is not the image reference digest', () => {
    const decision = evaluatePin(allowInput({ task: task({ imageId: OTHER }) }))
    expect(decision.outcome).toBe('allowed')
    expect(OTHER).not.toBe(DIGEST)
  })

  it('refuses the bootstrap tag as pin_missing before tags would matter', () => {
    const decision = evaluatePin(
      allowInput({
        describedImage: `registry.example/${'quiver-sanitize'}:${BOOTSTRAP_TAG}`,
        imageLookup: 'skipped',
        imageTags: [`pinned-${FIXTURE_COMMIT}`, FIXTURE_TAG],
      }),
    )
    expect(decision.reason).toBe('pin_missing')
  })

  it('refuses the 64-zero sentinel as pin_missing', () => {
    const decision = evaluatePin(
      allowInput({
        describedImage: `registry.example/${'quiver-sanitize'}@${SENTINEL_DIGEST}`,
        imageLookup: 'skipped',
        imageTags: [`pinned-${FIXTURE_COMMIT}`, FIXTURE_TAG],
      }),
    )
    expect(decision.reason).toBe('pin_missing')
    expect(decision.digest).toBe(SENTINEL_DIGEST)
  })

  it('refuses an image with neither a digest nor a tag as pin_unresolved', () => {
    const decision = evaluatePin(
      allowInput({
        describedImage: 'registry.example/quiver-sanitize',
        imageLookup: 'skipped',
      }),
    )
    expect(decision.reason).toBe('pin_unresolved')
  })

  it('refuses another tag as pin_unresolved', () => {
    const decision = evaluatePin(
      allowInput({
        describedImage: `registry.example/${'quiver-sanitize'}:v2026.01.01.1`,
        imageLookup: 'skipped',
      }),
    )
    expect(decision.reason).toBe('pin_unresolved')
  })

  it('refuses a missing image as pin_missing', () => {
    expect(evaluatePin(allowInput({ imageLookup: 'missing', imageTags: null })).reason).toBe(
      'pin_missing',
    )
  })

  it('refuses when either required tag is absent', () => {
    const onlyPinned = evaluatePin(allowInput({ imageTags: [`pinned-${FIXTURE_COMMIT}`] }))
    expect(onlyPinned.reason).toBe('pin_behind_api')
    expect(onlyPinned.compared.pinned_commit).toBe(FIXTURE_COMMIT)
    expect(onlyPinned.compared.release_tag).toBe('unreadable')
    expect(evaluatePin(allowInput({ imageTags: [FIXTURE_TAG] })).reason).toBe('pin_behind_api')
    const decoy = evaluatePin(
      allowInput({ imageTags: [`pinned-${'c'.repeat(40)}`, 'v1999.01.01.1'] }),
    )
    expect(decoy.reason).toBe('pin_behind_api')
    expect(decoy.compared.pinned_commit).toBe('unreadable')
    expect(decoy.compared.release_tag).toBe('unreadable')
  })

  it('refuses deploying immediately', () => {
    expect(evaluatePin(allowInput({ parameterText: fixtureSteadyText('deploying') })).reason).toBe(
      'api_deploying',
    )
  })

  it('refuses an unreadable parameter', () => {
    expect(evaluatePin(allowInput({ parameterText: 'unset' })).reason).toBe('deployed_unreadable')
    expect(evaluatePin(allowInput({ parameterText: null })).reason).toBe('deployed_unreadable')
    expect(parseDeployedRelease('steady abc v1')).toBeNull()
    expect(parseDeployedRelease('unset')).toBeNull()
    expect(parseDeployedRelease('steady not-a-commit')).toBeNull()
    expect(parseDeployedRelease(fixtureSteadyText())).toMatchObject({
      state: 'steady',
      commit: FIXTURE_COMMIT,
      tag: FIXTURE_TAG,
    })
  })

  it('refuses a task image that is not the described pin before the tag check', () => {
    const decision = evaluatePin(
      allowInput({
        task: task({ image: `registry.example/${'quiver-sanitize'}@sha256:${'e'.repeat(64)}` }),
        imageTags: [],
      }),
    )
    expect(decision.reason).toBe('image_not_pinned')
  })

  it('refuses a task on the sentinel even when the described image is pinned', () => {
    const decision = evaluatePin(
      allowInput({
        task: task({
          image: `registry.example/${'quiver-sanitize'}@${SENTINEL_DIGEST}`,
          imageId: SENTINEL_DIGEST,
        }),
      }),
    )
    expect(decision.reason).toBe('pin_missing')
  })

  it('refuses unreadable task metadata', () => {
    expect(evaluatePin(allowInput({ task: task({ imageId: null }) })).reason).toBe('pin_unresolved')
    expect(evaluatePin(allowInput({ task: task({ family: null }) })).reason).toBe('pin_unresolved')
  })

  it('stores malformed for a value outside the closed words', () => {
    const decision = evaluatePin(allowInput({ parameterText: 'unset' }))
    expect(decision.compared.deployed_commit).toBe('unreadable')
    expect(decision.compared.reason).toBe('deployed_unreadable')
  })
})

describe('reason codes', () => {
  it('rejects an unknown code', () => {
    expect(() => assertKnownReason('skip')).toThrow(/unknown pin reason/)
    expect(assertKnownReason('pin_missing')).toBe('pin_missing')
    expect(comparedOf({ reason: 'pin_missing', family: 'other-family' }).family).toBe('malformed')
    expect(comparedOf({ reason: null, digest: 'sha256:zz' }).digest).toBe('malformed')
    expect(formatWord('unreadable', 'side')).toBe('unreadable')
    expect(formatWord('quiver-sanitize:12', 'revision')).toBe('quiver-sanitize:12')
    expect(PIN_REASONS).toContain('addendum_refused')
    expect(PIN_REASONS).toContain('sanitize_run_tag')
  })
})

describe('steadyWriteDecision', () => {
  const applied = 'quiver-sanitize:12'
  const previous = 'b'.repeat(40)
  const ok = {
    releaseCommit: FIXTURE_COMMIT,
    appliedRevision: applied,
    deployment: {
      status: 'PRIMARY',
      rollout: 'COMPLETED',
      taskDefinition: applied,
      quiverCommitSha: FIXTURE_COMMIT,
    },
  }

  it('allows only the revision this job applied on the same commit', () => {
    expect(steadyWriteDecision(ok)).toBe('allow')
  })

  it('refuses a different revision even when the commit matches', () => {
    expect(
      steadyWriteDecision({
        ...ok,
        deployment: {
          status: 'PRIMARY',
          rollout: 'COMPLETED',
          taskDefinition: 'quiver-sanitize:11',
          quiverCommitSha: FIXTURE_COMMIT,
        },
      }),
    ).toBe('refuse')
  })

  it('refuses a rollback onto the previous revision', () => {
    expect(
      steadyWriteDecision({
        releaseCommit: FIXTURE_COMMIT,
        appliedRevision: applied,
        deployment: {
          status: 'PRIMARY',
          rollout: 'COMPLETED',
          taskDefinition: 'quiver-sanitize:11',
          quiverCommitSha: previous,
        },
      }),
    ).toBe('refuse')
  })

  it('refuses when the task definition commit differs from the release commit', () => {
    expect(
      steadyWriteDecision({
        ...ok,
        deployment: { ...ok.deployment, quiverCommitSha: previous },
      }),
    ).toBe('refuse')
  })

  it('refuses a second deployment or an incomplete rollout', () => {
    expect(steadyWriteDecision({ ...ok, deployment: null })).toBe('refuse')
    expect(
      steadyWriteDecision({
        ...ok,
        deployment: {
          status: 'PRIMARY',
          rollout: 'IN_PROGRESS',
          taskDefinition: applied,
          quiverCommitSha: FIXTURE_COMMIT,
        },
      }),
    ).toBe('refuse')
    expect(
      steadyWriteDecision({
        ...ok,
        deployment: {
          status: 'ACTIVE',
          rollout: 'COMPLETED',
          taskDefinition: applied,
          quiverCommitSha: FIXTURE_COMMIT,
        },
      }),
    ).toBe('refuse')
  })
})
