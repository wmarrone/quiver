import { describe, expect, it } from 'vitest'
import { buildRunFinal } from '../audit/auditRecord.js'
import { fixtureAudit, runWritableFixture } from '../pipelineFixture.js'
import { column } from '../pipelineFixtureRows.js'

describe('QVR-255 run record', () => {
  it('QVR-255-AC3b-record: a dropped key is on run.final and the raw key is not', async () => {
    const paths = Array.from({ length: 21 }, (_, index) => {
      const name = `n${index}`
      return `  - table: patient\n    path: payload.${name}.kept\n    action: keep\n    semantic_role: operational_metadata\n    identifies: none\n    notes: Mapped so the unknown sibling has an ancestor.\n`
    }).join('')
    const document: Record<string, unknown> = {}
    for (let index = 0; index < 21; index += 1) {
      document[`n${index}`] = { kept: 1, smith: 'QV255SENTINEL' }
    }
    const written: string[] = []
    const write = process.stdout.write.bind(process.stdout)
    process.stdout.write = ((chunk: string | Uint8Array) => {
      written.push(String(chunk))
      return true
    }) as typeof process.stdout.write
    try {
      await runWritableFixture(undefined, undefined, {
        mapSuffix: `  - table: patient\n    column: payload\n    action: keep\n    semantic_role: operational_metadata\n    identifies: none\n    unmapped: drop\n    notes: Fixture drop column.\n${paths}`,
        extraColumns: [column('patient', 'payload', 'json', 'YES', '', null)],
        jsonDocs: { 'patient.payload': [document] },
      })
    } finally {
      process.stdout.write = write
    }
    const final = fixtureAudit.find((item) => item.line.event === 'run.final')
    expect(final?.line.outcome).toBe('success')
    const drops = final?.line.json_key_drops as {
      table: string
      column: string
      path: string
      count: number
    }[]
    expect(drops).toHaveLength(20)
    expect(drops.find((row) => row.path === 'payload.<other>')).toEqual({
      table: 'patient',
      column: 'payload',
      path: 'payload.<other>',
      count: 2,
    })
    const blob = `${JSON.stringify(fixtureAudit)}\n${written.join('')}`
    expect(blob).not.toContain('smith')
    expect(blob).not.toContain('QV255SENTINEL')
  }, 30_000)

  it('QVR-255 buildRunFinal: empty drops, and an at-sign is rejected', () => {
    const input = {
      runId: '20261028-abcd1234',
      mapVersion: 15,
      mapSha256: 'a'.repeat(64),
      sanitizerCommit: 'b'.repeat(40),
      censusEdition: '2020 Census DHC Table P1',
      censusSha256: 'c'.repeat(64),
      operatorArn: 'arn:aws:iam::1:role/sanitize-operator',
      pepper: 'pepper-value',
      asOf: '2026-11-24T00:00:00.000Z',
      stopAfter: null,
      outcome: 'success' as const,
      cloneKind: 'clone' as const,
      smoke: 'pass' as const,
      jsonWalkMs: 1,
      packKey: null,
      packSha256: null,
      teardown: 'ok' as const,
    }
    expect(buildRunFinal(input).json_key_drops).toEqual([])
    expect(() =>
      buildRunFinal({
        ...input,
        jsonKeyDrops: [{ table: 't', column: 'c', path: 'c.a@b', count: 1 }],
      }),
    ).toThrow(/contains @/)
  })
})
