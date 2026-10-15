import { describe, expect, it } from 'vitest'
import { MemoryAssistantLimiter } from '../../services/assistant/assistantLimiter'
import { chargeMcpPost } from '../mcpRateCharge'

describe('chargeMcpPost', () => {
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
