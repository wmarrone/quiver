import { beforeEach, describe, expect, it, vi } from 'vitest'
import { composedWrite } from '../composedWrite'
import { runIwmsWrite } from '../iwmsWriteTool'

vi.mock('../composedWrite', () => ({
  composedWrite: vi.fn(),
}))

describe('document credential hygiene', () => {
  beforeEach(() => {
    vi.mocked(composedWrite).mockReset()
  })

  it('QVR-167-AC13 stores no upload credential and no signature', async () => {
    vi.mocked(composedWrite).mockResolvedValue({
      status: 201,
      principal: null,
      body: {
        document: { slug: 'docabcdefghijklmnopqrs12' },
        upload: {
          url: 'https://example.invalid/post',
          fields: { Policy: 'policy-value', 'X-Amz-Signature': 'sig-value' },
        },
      },
    })
    const stored: unknown[] = []
    const audits: unknown[] = []
    await runIwmsWrite(
      {
        handle: () => undefined,
        authorization: 'Bearer token',
        remoteAddress: '203.0.113.10',
        actingOrgId: 5,
        audit: async (details: unknown) => {
          audits.push(details)
        },
      } as never,
      {
        tool: 'create_iwms_record',
        resource: 'document',
        writeOp: 'create',
        method: 'POST',
        path: '/api/documents',
        body: '{}',
      },
      {
        claim: async () => ({ kind: 'claimed' }),
        store: async (result) => {
          stored.push(result)
        },
        release: async () => undefined,
      },
    )
    const text = JSON.stringify({ stored, audits })
    expect(text).not.toContain('X-Amz-Signature')
    expect(text).not.toContain('Policy')
    expect(text).not.toContain('sig-value')
    expect(JSON.stringify(stored)).not.toContain('upload')
  })
})
