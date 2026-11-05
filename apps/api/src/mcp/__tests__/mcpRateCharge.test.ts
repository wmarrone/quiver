import { describe, expect, it } from 'vitest'
import {
  ASSISTANT_CALL_CEILING,
  ASSISTANT_DEACTIVATE_HOUR_WINDOW_MS,
  ASSISTANT_WRITE_DAY_WINDOW_MS,
  MemoryAssistantLimiter,
  assistantLimit,
  assistantLimitMax,
} from '../../services/assistant/assistantLimiter'
import {
  chargeDeactivateHour,
  chargeMcpPost,
  chargeMcpWrite,
  resolvedCallMax,
  resolvedDeactivateHourMax,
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

describe('deactivation hour limit', () => {
  it('clamps above 60, allows 0, and refuses a bad value including the first hit', async () => {
    await expect(resolvedDeactivateHourMax(undefined)).resolves.toBe(60)
    await expect(resolvedDeactivateHourMax(async () => 61)).resolves.toBe(60)
    await expect(resolvedDeactivateHourMax(async () => 0)).resolves.toBe(0)
    await expect(resolvedDeactivateHourMax(async () => -4)).resolves.toBe(-1)
    await expect(resolvedDeactivateHourMax(async () => 'invalid')).resolves.toBe(-1)
    await expect(
      resolvedDeactivateHourMax(async () => {
        throw new Error('settings')
      }),
    ).resolves.toBe(-1)
    const open = new MemoryAssistantLimiter()
    await expect(chargeDeactivateHour(open, 4, 0)).resolves.toBe(true)
    const closed = new MemoryAssistantLimiter()
    await expect(chargeDeactivateHour(closed, 4, -1)).resolves.toBe(false)
    expect(ASSISTANT_DEACTIVATE_HOUR_WINDOW_MS).toBe(3_600_000)
    let now = 1_000
    const clock = new MemoryAssistantLimiter(() => now)
    for (let i = 0; i < 60; i += 1) {
      await expect(chargeDeactivateHour(clock, 4, 60)).resolves.toBe(true)
    }
    await expect(chargeDeactivateHour(clock, 4, 60)).resolves.toBe(false)
    now += ASSISTANT_DEACTIVATE_HOUR_WINDOW_MS
    await expect(chargeDeactivateHour(clock, 4, 60)).resolves.toBe(true)
  })
})
