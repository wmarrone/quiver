import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(__dirname, '../../../../../')

describe('file-relay task policies', () => {
  it('API task policy lists inbound only and has no inbound Get', () => {
    const raw = readFileSync(path.join(repoRoot, 'docs/iam/api-task-role.policy.json'), 'utf8')
    const statements = JSON.parse(raw) as Array<{
      Sid?: string
      Action: string | string[]
      Resource: string | string[]
      Condition?: { StringLike?: { 's3:prefix'?: string[] } }
    }>
    const inbox = statements.find((s) => s.Sid === 'ListSunoInboundInboxOnly')
    expect(inbox).toBeDefined()
    const actions = Array.isArray(inbox!.Action) ? inbox!.Action : [inbox!.Action]
    expect(actions).toEqual(['s3:ListBucket', 's3:GetBucketLocation'])
    expect(inbox!.Resource).toContain('file-relay')
    expect(inbox!.Condition?.StringLike?.['s3:prefix']).toEqual([
      'partners/suno/inbound/',
      'partners/suno/inbound/*',
    ])
    const splitGet = statements.find((s) => s.Sid === 'GetSunoSplitPrefix')
    expect(splitGet).toBeDefined()
    const splitActs = Array.isArray(splitGet!.Action) ? splitGet!.Action : [splitGet!.Action]
    expect(splitActs).toEqual(['s3:GetObject'])
    expect(splitGet!.Resource).toMatch(/file-relay.*\/cdr\/suno\/split\/\*$/)
    const archiveGet = statements.find((s) => s.Sid === 'GetSunoArchivePrefix')
    expect(archiveGet).toBeDefined()
    const archiveActs = Array.isArray(archiveGet!.Action) ? archiveGet!.Action : [archiveGet!.Action]
    expect(archiveActs).toEqual(['s3:GetObject', 's3:GetObjectVersion'])
    expect(archiveGet!.Resource).toMatch(/file-relay.*\/cdr\/suno\/archive\/\*$/)
    for (const s of statements) {
      const acts = Array.isArray(s.Action) ? s.Action : [s.Action]
      const resources = Array.isArray(s.Resource) ? s.Resource : [s.Resource]
      const touchesInbound = resources.some(
        (r) => r.includes('partners/suno/inbound') || r.endsWith('file-relay-<hipaa-prod-account-id>'),
      )
      if (!touchesInbound) continue
      expect(acts.some((a) => a === 's3:GetObject' || a === 's3:GetObjectVersion')).toBe(false)
    }
  })

  it('splitter terraform has no Sage outbound Put', () => {
    const raw = readFileSync(path.join(repoRoot, 'infra/envs/prod/suno_split.tf'), 'utf8')
    expect(raw).not.toMatch(/partners\/sage\/outbound/)
    expect(raw).toMatch(/partners\/suno\/inbound/)
  })

  it('publisher terraform Gets split and Puts outbound, with no inbound Get', () => {
    const raw = readFileSync(path.join(repoRoot, 'infra/envs/prod/sage_publish.tf'), 'utf8')
    expect(raw).toMatch(/cdr\/suno\/split\/\*/)
    expect(raw).toMatch(/partners\/sage\/outbound\/\*/)
    expect(raw).not.toMatch(/partners\/suno\/inbound/)
    expect(raw).not.toMatch(/cdr\/suno\/archive/)
    expect(raw).toMatch(/kms:ViaService/)
    expect(raw).not.toMatch(/APP_FIELDS/)
  })
})
