import { describe, expect, it } from 'vitest'
import {
  ASSISTANT_AUTHORIZE_PER_MINUTE,
  ASSISTANT_CALL_CEILING,
  ASSISTANT_MCP_IP_PER_MINUTE,
  ASSISTANT_MCP_USER_PER_MINUTE,
  ASSISTANT_READ_PER_MINUTE,
  ASSISTANT_REVOKE_PER_MINUTE,
  ASSISTANT_TOKEN_PER_MINUTE,
  ASSISTANT_WRITE_DAY_WINDOW_MS,
  MemoryAssistantLimiter,
  TypeOrmAssistantLimiter,
  assistantLimitMax,
} from '../assistantLimiter'

describe('assistant limits', () => {
  it('keeps the OAuth and direct Bearer read limits where they were', () => {
    expect({
      authorize: ASSISTANT_AUTHORIZE_PER_MINUTE,
      token: ASSISTANT_TOKEN_PER_MINUTE,
      revoke: ASSISTANT_REVOKE_PER_MINUTE,
      read: ASSISTANT_READ_PER_MINUTE,
      mcpIp: ASSISTANT_MCP_IP_PER_MINUTE,
      mcpUser: ASSISTANT_MCP_USER_PER_MINUTE,
      ceiling: ASSISTANT_CALL_CEILING,
    }).toEqual({
      authorize: 10,
      token: 20,
      revoke: 20,
      read: 120,
      mcpIp: 300,
      mcpUser: 300,
      ceiling: 300,
    })
  })
})

describe('assistantLimitMax', () => {
  it('clamps 301 to 300, keeps 0, and refuses a negative or non-numeric max', () => {
    expect(assistantLimitMax(301, ASSISTANT_CALL_CEILING)).toBe(300)
    expect(assistantLimitMax(0, ASSISTANT_CALL_CEILING)).toBe(0)
    expect(assistantLimitMax(-1, ASSISTANT_CALL_CEILING)).toBe(-1)
    expect(assistantLimitMax(1.5, ASSISTANT_CALL_CEILING)).toBe(-1)
    expect(assistantLimitMax('invalid', null)).toBe(-1)
    expect(assistantLimitMax(40, null)).toBe(40)
  })
})

describe('MemoryAssistantLimiter', () => {
  it('refuses the first hit when the max is negative or not an integer, and skips the count at 0', async () => {
    const limiter = new MemoryAssistantLimiter()
    await expect(limiter.allow('user', -1)).resolves.toBe(false)
    await expect(limiter.allow('user', 1.2)).resolves.toBe(false)
    for (let i = 0; i < 5; i += 1) {
      await expect(limiter.allow('open', 0)).resolves.toBe(true)
    }
  })

  it('clamps a 301 write setting to 300 and refuses the 301st, and 0 allows the 301st', async () => {
    const capped = new MemoryAssistantLimiter()
    const max = assistantLimitMax(301, ASSISTANT_CALL_CEILING)
    for (let i = 0; i < 300; i += 1) {
      await expect(capped.allow('write', max)).resolves.toBe(true)
    }
    await expect(capped.allow('write', max)).resolves.toBe(false)
    const open = new MemoryAssistantLimiter()
    const unlimited = assistantLimitMax(0, ASSISTANT_CALL_CEILING)
    for (let i = 0; i < 301; i += 1) {
      await expect(open.allow('write', unlimited)).resolves.toBe(true)
    }
  })

  it('stops the day bucket at a positive max and not at 0, using the injected window', async () => {
    let now = 1_000
    const limiter = new MemoryAssistantLimiter(() => now)
    await expect(limiter.allow('day', 1, ASSISTANT_WRITE_DAY_WINDOW_MS)).resolves.toBe(true)
    await expect(limiter.allow('day', 1, ASSISTANT_WRITE_DAY_WINDOW_MS)).resolves.toBe(false)
    now += ASSISTANT_WRITE_DAY_WINDOW_MS
    await expect(limiter.allow('day', 1, ASSISTANT_WRITE_DAY_WINDOW_MS)).resolves.toBe(true)
    for (let i = 0; i < 3; i += 1) {
      await expect(limiter.allow('day0', 0, ASSISTANT_WRITE_DAY_WINDOW_MS)).resolves.toBe(true)
    }
  })
})

describe('TypeOrmAssistantLimiter', () => {
  it('refuses a negative or non-numeric max and allows 0 without touching the store', async () => {
    const query = () => {
      throw new Error('store should not be used')
    }
    const limiter = new TypeOrmAssistantLimiter({ query } as never)
    await expect(limiter.allow('bucket', -3)).resolves.toBe(false)
    await expect(limiter.allow('bucket', Number.NaN)).resolves.toBe(false)
    await expect(limiter.allow('bucket', 0)).resolves.toBe(true)
  })
})
