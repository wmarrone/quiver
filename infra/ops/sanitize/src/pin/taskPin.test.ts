import { describe, expect, it } from 'vitest'
import { FIXTURE_DIGEST } from './deployedReleaseFixture.js'
import { passingPinParts } from './passingPin.js'
import { checkTaskPin, parseTaskDocument } from './taskPin.js'

const RUN_ID = '20261028-abcd1234'
const TASK = 'arn:aws:ecs:us-east-2:1:task/quiver-sanitize/abc'

describe('task pin', () => {
  it('allows the documented shape when ImageID is not the image digest', async () => {
    const parts = passingPinParts(RUN_ID, TASK)
    const check = await checkTaskPin({ env: {}, runId: RUN_ID, ...parts })
    expect(check.decision.outcome).toBe('allowed')
    expect(check.imageId).toBe(`sha256:${'d'.repeat(64)}`)
    expect(check.imageId).not.toBe(FIXTURE_DIGEST)
  })

  it('fails closed when Family, Revision, Image, or ImageID is missing', async () => {
    const parts = passingPinParts(RUN_ID, TASK)
    const body = {
      TaskARN: TASK,
      Family: 'quiver-sanitize',
      Revision: 12,
      Containers: [
        { name: 'sanitize', Image: `registry.example/quiver-sanitize@${FIXTURE_DIGEST}` },
      ],
    }
    const check = await checkTaskPin({
      env: {},
      runId: RUN_ID,
      ...parts,
      readTaskDocument: async () => parseTaskDocument(body),
    })
    expect(check.decision.reason).toBe('pin_unresolved')
    expect(parseTaskDocument({ Family: 'quiver-sanitize' }).image).toBeNull()
  })

  it('refuses a missing run id, a different value, and a sanitize tag that is not true', async () => {
    const parts = passingPinParts(RUN_ID, TASK)
    const missing = await checkTaskPin({
      env: {},
      runId: RUN_ID,
      ...parts,
      listTaskTags: async () => [{ key: 'quiver:sanitize-run', value: 'true' }],
    })
    expect(missing.decision.reason).toBe('run_id_mismatch')
    const other = await checkTaskPin({
      env: {},
      runId: RUN_ID,
      ...parts,
      listTaskTags: async () => [
        { key: 'quiver:sanitize-run', value: 'true' },
        { key: 'quiver:run-id', value: 'not-the-run' },
      ],
    })
    expect(other.decision.reason).toBe('run_id_mismatch')
    expect(JSON.stringify(other.decision.compared)).not.toContain('not-the-run')
    const malformed = await checkTaskPin({
      env: {},
      runId: RUN_ID,
      ...parts,
      listTaskTags: async () => [
        { key: 'quiver:sanitize-run', value: 'true' },
        { key: 'quiver:run-id', value: 'not a run id' },
      ],
    })
    expect(malformed.decision.reason).toBe('run_id_mismatch')
    expect(malformed.runIdTag).toBe('malformed')
    expect(JSON.stringify(malformed)).not.toContain('not a run id')
    const wrong = await checkTaskPin({
      env: {},
      runId: RUN_ID,
      ...parts,
      listTaskTags: async () => [
        { key: 'quiver:sanitize-run', value: 'false' },
        { key: 'quiver:run-id', value: RUN_ID },
      ],
    })
    expect(wrong.decision.reason).toBe('sanitize_run_tag')
    const absent = await checkTaskPin({
      env: {},
      runId: RUN_ID,
      ...parts,
      listTaskTags: async () => [{ key: 'quiver:run-id', value: RUN_ID }],
    })
    expect(absent.decision.reason).toBe('sanitize_run_tag')
  })

  it('does not refuse sanitize-run when the value is exactly true', async () => {
    const parts = passingPinParts(RUN_ID, TASK)
    const check = await checkTaskPin({ env: {}, runId: RUN_ID, ...parts })
    expect(check.decision.reason).not.toBe('sanitize_run_tag')
  })

  it('refuses lookup_failed when the tag read throws and does not call the pin', async () => {
    let called = false
    const parts = passingPinParts(RUN_ID, TASK)
    const check = await checkTaskPin({
      env: {},
      runId: RUN_ID,
      ...parts,
      listTaskTags: async () => {
        throw new Error('denied')
      },
      resolvePin: async (task) => {
        called = true
        return parts.resolvePin(task)
      },
    })
    expect(check.decision.reason).toBe('lookup_failed')
    expect(called).toBe(false)
  })

  it('returns lookup_failed when the pin read throws', async () => {
    const parts = passingPinParts(RUN_ID, TASK)
    const check = await checkTaskPin({
      env: {},
      runId: RUN_ID,
      ...parts,
      resolvePin: async () => {
        throw new Error('pin read failed')
      },
    })
    expect(check.decision.reason).toBe('lookup_failed')
    expect(check.imageId).toBe(`sha256:${'d'.repeat(64)}`)
  })

  it('refuses a document path override before the pin', async () => {
    const parts = passingPinParts(RUN_ID, TASK)
    const check = await checkTaskPin({
      env: { SANITIZE_IMAGE_MIGRATIONS: '/tmp/other.json' },
      runId: RUN_ID,
      ...parts,
    })
    expect(check.decision.reason).toBe('pin_unresolved')
  })
})
