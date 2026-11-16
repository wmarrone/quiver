import { describe, expect, it } from 'vitest'
import { MCP_TOOLS } from '../tools'
import type { Request } from 'express'
import {
  assistantGrantId,
  deactivatePostDecision,
  EXTRA_DEACTIVATE_BODY,
  toolAuditLog,
  writeAllowed,
} from '../mcpDeactivatePost'

describe('one deactivation per POST', () => {
  it('runs the first deactivate and refuses the rest before a charge', () => {
    const state = { used: false }
    const deactivate = { name: 'deactivate_iwms_record', writes: true, deferWriteCharge: true }
    expect(deactivatePostDecision(state, deactivate)).toBe('run')
    expect(deactivatePostDecision(state, deactivate)).toBe('extra')
    expect(EXTRA_DEACTIVATE_BODY.error).toContain('Only one deactivation')
    expect(deactivatePostDecision(state, { name: 'create_iwms_record', writes: true })).toBe(
      'charge',
    )
    expect(
      deactivatePostDecision(state, {
        name: 'update_iwms_record',
        writes: true,
        deferWriteCharge: true,
      }),
    ).toBe('run')
    expect(deactivatePostDecision(state, { name: 'get_iwms_record' })).toBe('run')
    const confirm = MCP_TOOLS.find((tool) => tool.name === 'confirm_document')
    const download = MCP_TOOLS.find((tool) => tool.name === 'get_document_download_url')
    expect(confirm?.writes).toBe(true)
    expect(deactivatePostDecision({ used: false }, confirm ?? null)).toBe('charge')
    expect(download?.writes).toBeUndefined()
    expect(deactivatePostDecision({ used: false }, download ?? null)).toBe('run')
    expect(deactivatePostDecision(state, null)).toBe('run')
  })

  it('reads the assistant grant off the request', async () => {
    const logged: unknown[] = []
    const bearer = {
      principal: {
        homeOrgSlug: 'home',
        authn: {
          method: 'assistant_bearer',
          grantId: 9,
          oauthClientId: 'client',
          grantSlug: 'grant',
          writeAllowed: true,
        },
      },
      audit: { log: async (row: unknown) => logged.push(row) },
    } as unknown as Request
    const audit = toolAuditLog(bearer)
    expect(audit).toEqual(expect.any(Function))
    await audit?.({ phase: 'result' })
    expect(logged).toEqual([
      expect.objectContaining({
        action: 'assistant.mcp',
        resourceId: 9,
        details: expect.objectContaining({ phase: 'result', grantSlug: 'grant' }),
      }),
    ])
    expect(writeAllowed(bearer)).toBe(true)
    expect(assistantGrantId(bearer)).toBe(9)

    const reader = {
      principal: { authn: { method: 'assistant_bearer', grantId: 9, writeAllowed: false } },
    } as unknown as Request
    expect(writeAllowed(reader)).toBe(false)
    const session = { principal: { authn: { method: 'session' } } } as unknown as Request
    expect(toolAuditLog(session)).toBeUndefined()
    expect(writeAllowed(session)).toBe(false)
    expect(assistantGrantId(session)).toBeUndefined()
    expect(writeAllowed({} as Request)).toBe(false)
    expect(assistantGrantId({} as Request)).toBeUndefined()
  })
})
