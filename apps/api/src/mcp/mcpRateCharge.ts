import {
  ASSISTANT_MCP_USER_PER_MINUTE,
  assistantLimit,
  type AssistantLimiter,
} from '../services/assistant/assistantLimiter'

/**
 * One per-user charge for `POST /mcp`. Returns how many slots were granted.
 * Drives `AssistantLimiter.allow` once per slot and stops at the first denial.
 * A post with no known tool call still requests the floor of one slot.
 */
export async function chargeMcpPost(
  limiter: AssistantLimiter,
  userId: number,
  knownCount: number,
): Promise<number> {
  const slots = Math.max(1, knownCount)
  const max = assistantLimit(ASSISTANT_MCP_USER_PER_MINUTE)
  let granted = 0
  for (let i = 0; i < slots; i += 1) {
    const allowed = await limiter.allow(`user:mcp:${userId}`, max)
    if (!allowed) break
    granted += 1
  }
  return granted
}
