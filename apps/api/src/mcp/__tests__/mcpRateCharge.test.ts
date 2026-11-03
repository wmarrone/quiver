import { describe, expect, it } from 'vitest'
import {
  ASSISTANT_CALL_CEILING,
  ASSISTANT_WRITE_DAY_WINDOW_MS,
  MemoryAssistantLimiter,
  assistantLimit,
  assistantLimitMax,
} from '../../services/assistant/assistantLimiter'
import {
  chargeMcpPost,
  chargeMcpWrite,
  resolvedCallMax,
  resolvedWriteMaxes,
} from '../mcpRateCharge'

describe('chargeMcpPost', () => {
  it('refuses call 301 at the production max and allows it when the max is 0', async () => {
    const capped = new MemoryAssistantLimiter()
    await expect(chargeMcpPost(capped, 7, 300, ASSISTANT_CALL_CEILING)).resolves.toBe(300)
    await expect(chargeMcpPost(capped, 7, 1, ASSISTANT_CALL_CEILING)).resolves.toBe(0)
    const open = new MemoryAssistantLimiter()
    await expect(chargeMcpPost(open, 7, 301, 0)).resolves.toBe(301)
    const ip = new MemoryAssistantLimiter()
    for (let i = 0; i < 300; i += 1) {
      await expect(ip.allow('ip:mcp:203.0.113.10', ASSISTANT_CALL_CEILING)).resolves.toBe(true)
    }
    await expect(ip.allow('ip:mcp:203.0.113.10', ASSISTANT_CALL_CEILING)).resolves.toBe(false)
    const openIp = new MemoryAssistantLimiter()
    for (let i = 0; i < 301; i += 1) {
      await expect(openIp.allow('ip:mcp:203.0.113.10', 0)).resolves.toBe(true)
    }
  })

  it('grants slots in order and stops at the first denial', async () => {
    const limiter = new MemoryAssistantLimiter()
    const userId = 7
    let calls = 0
    const counting = {
      allow: async (bucket: string) => {
        calls += 1
        expect(bucket).toBe(`user:mcp:${userId}`)
        return calls < 3
      },
    }
    await expect(chargeMcpPost(counting, userId, 5)).resolves.toBe(2)
    await expect(chargeMcpPost(limiter, userId, 0)).resolves.toBe(1)
    const blocked = { allow: async () => false }
    await expect(chargeMcpPost(blocked, userId, 0)).resolves.toBe(0)
    await expect(chargeMcpPost(blocked, userId, 2)).resolves.toBe(0)
  })
})

describe('resolved ceilings', () => {
  it('uses the catalog default, clamps a stored value, and refuses a failed read', async () => {
    const calls = assistantLimit(assistantLimitMax(ASSISTANT_CALL_CEILING, ASSISTANT_CALL_CEILING))
    await expect(resolvedCallMax(undefined)).resolves.toBe(calls)
    await expect(resolvedCallMax(async () => 40)).resolves.toBe(assistantLimit(40))
    await expect(resolvedCallMax(async () => 0)).resolves.toBe(0)
    await expect(
      resolvedCallMax(async () => {
        throw new Error('settings')
      }),
    ).resolves.toBe(-1)
    await expect(resolvedWriteMaxes(undefined, undefined)).resolves.toEqual({
      perMinute: ASSISTANT_CALL_CEILING,
      perDay: 0,
    })
    await expect(
      resolvedWriteMaxes(
        async () => 301,
        async () => 12,
      ),
    ).resolves.toEqual({
      perMinute: ASSISTANT_CALL_CEILING,
      perDay: 12,
    })
    await expect(
      resolvedWriteMaxes(
        async () => {
          throw new Error('minute')
        },
        async () => {
          throw new Error('day')
        },
      ),
    ).resolves.toEqual({ perMinute: -1, perDay: -1 })
  })
})

describe('chargeMcpWrite', () => {
  it('charges the minute bucket and then the day bucket for each call', async () => {
    const limiter = new MemoryAssistantLimiter()
    for (let i = 0; i < 10; i += 1) {
      await expect(chargeMcpWrite(limiter, 7, 10, 0)).resolves.toBe(true)
    }
    await expect(chargeMcpWrite(limiter, 7, 10, 0)).resolves.toBe(false)
    const day = new MemoryAssistantLimiter()
    await expect(chargeMcpWrite(day, 9, 0, 1)).resolves.toBe(true)
    await expect(chargeMcpWrite(day, 9, 0, 1)).resolves.toBe(false)
    expect(ASSISTANT_WRITE_DAY_WINDOW_MS).toBe(86_400_000)
  })
})
