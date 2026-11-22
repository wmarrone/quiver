import { describe, expect, it } from 'vitest'
import { fixtureAudit, runWritableFixture } from './pipelineFixture.js'
import { column } from './pipelineFixtureRows.js'

const SENTINEL = 'QV216SENTINEL'

const MAP_SUFFIX = `  - table: patient
    column: payload
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: A walked JSON column other than scheduled_work_item.payload_json.
  - table: patient
    path: payload.known
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: The one key this fixture classifies.
`

interface Outcome {
  reason: unknown
  audit: string
  stdout: string
}

async function runWithKey(key: string): Promise<Outcome> {
  const written: string[] = []
  const write = process.stdout.write.bind(process.stdout)
  process.stdout.write = ((chunk: string | Uint8Array) => {
    written.push(String(chunk))
    return true
  }) as typeof process.stdout.write
  try {
    await expect(
      runWritableFixture(undefined, undefined, {
        mapSuffix: MAP_SUFFIX,
        extraColumns: [column('patient', 'payload', 'json', 'YES', '', null)],
        jsonDocs: { 'patient.payload': [{ known: 1, [key]: SENTINEL }] },
      }),
    ).rejects.toThrow(/^unmapped json path patient\.payload\./)
  } finally {
    process.stdout.write = write
  }
  const final = fixtureAudit.find((item) => item.line.event === 'run.final')
  expect(final?.line.outcome).toBe('failed')
  return {
    reason: final?.line.reason,
    audit: JSON.stringify(fixtureAudit),
    stdout: written.join(''),
  }
}

describe('run.final.reason for an unmapped JSON path (QVR-216)', () => {
  it('QVR-216-AC3: names the first unmapped path and never the stored value', async () => {
    const outcome = await runWithKey('extra')
    expect(outcome.reason).toBe('unmapped_json_path:patient.payload.extra')
    expect(outcome.audit).not.toContain(SENTINEL)
    expect(outcome.stdout).not.toContain(SENTINEL)
  })

  it('QVR-216-AC3-filter: a key the schema-path filter drops yields the bare code', async () => {
    const outcome = await runWithKey('Jordan')
    expect(outcome.reason).toBe('unmapped_json_path')
    expect(outcome.audit).not.toContain('Jordan')
    expect(outcome.stdout).not.toContain('Jordan')
    expect(outcome.audit).not.toContain(SENTINEL)
    expect(outcome.stdout).not.toContain(SENTINEL)
  })

  it('QVR-216-AC3-overflow: a 200-character reason is kept and a 201-character one becomes the bare code', async () => {
    const kept = await runWithKey('a'.repeat(165))
    expect(kept.reason).toBe(`unmapped_json_path:patient.payload.${'a'.repeat(165)}`)
    expect(String(kept.reason)).toHaveLength(200)
    const overflow = await runWithKey('a'.repeat(166))
    expect(overflow.reason).toBe('unmapped_json_path')
    expect(overflow.audit).not.toContain(SENTINEL)
    expect(overflow.stdout).not.toContain(SENTINEL)
  })
})
