import {
  ASSISTANT_CALL_CEILING,
  ASSISTANT_DEACTIVATE_HOUR_CEILING,
  ASSISTANT_DEACTIVATE_HOUR_WINDOW_MS,
  ASSISTANT_MCP_USER_PER_MINUTE,
  ASSISTANT_WRITE_DAY_WINDOW_MS,
  assistantLimit,
  assistantLimitMax,
  type AssistantLimiter,
} from '../services/assistant/assistantLimiter'

/**
 * One per-user charge for `POST /mcp`. Returns how many slots were granted.
 * Drives `AssistantLimiter.allow` once per slot and stops at the first denial.
 * A post with no known tool call still requests the floor of one slot.
 * `max` is the already-resolved call ceiling. Omitted uses the production default.
 */
export async function chargeMcpPost(
  limiter: AssistantLimiter,
  userId: number,
  knownCount: number,
  max = assistantLimit(ASSISTANT_MCP_USER_PER_MINUTE),
): Promise<number> {
  const slots = Math.max(1, knownCount)
  let granted = 0
  for (let i = 0; i < slots; i += 1) {
    const allowed = await limiter.allow(`user:mcp:${userId}`, max)
    if (!allowed) break
    granted += 1
  }
  return granted
}

/** Production call ceiling, raised in integration when the resolved max is positive. */
export async function resolvedCallMax(
  read: (() => Promise<number | 'invalid'>) | undefined,
): Promise<number> {
  let raw: number | 'invalid' = ASSISTANT_MCP_USER_PER_MINUTE
  if (read != null) {
    try {
      raw = await read()
    } catch {
      raw = 'invalid'
    }
  }
  const resolved = assistantLimitMax(raw, ASSISTANT_CALL_CEILING)
  return resolved <= 0 ? resolved : assistantLimit(resolved)
}

/** Write ceilings. They do not go through `assistantLimit`. A missing reader uses the catalog default. */
export async function resolvedWriteMaxes(
  perMinute: (() => Promise<number | 'invalid'>) | undefined,
  perDay: (() => Promise<number | 'invalid'>) | undefined,
): Promise<{ perMinute: number; perDay: number }> {
  const read = async (
    fn: (() => Promise<number | 'invalid'>) | undefined,
    fallback: number,
  ): Promise<number | 'invalid'> => {
    if (fn == null) return fallback
    try {
      return await fn()
    } catch {
      return 'invalid'
    }
  }
  return {
    perMinute: assistantLimitMax(
      await read(perMinute, ASSISTANT_CALL_CEILING),
      ASSISTANT_CALL_CEILING,
    ),
    perDay: assistantLimitMax(await read(perDay, 0), null),
  }
}

/** One write-tool call. Charges the minute bucket, then the day bucket. */
export async function chargeMcpWrite(
  limiter: AssistantLimiter,
  userId: number,
  perMinute: number,
  perDay: number,
): Promise<boolean> {
  const minute = await limiter.allow(`user:mcp-write:min:${userId}`, perMinute)
  if (!minute) return false
  return limiter.allow(`user:mcp-write:day:${userId}`, perDay, ASSISTANT_WRITE_DAY_WINDOW_MS)
}

/** Hour ceiling for deactivation attempts. It does not go through `assistantLimit`. */
export async function resolvedDeactivateHourMax(
  read: (() => Promise<number | 'invalid'>) | undefined,
): Promise<number> {
  let raw: number | 'invalid' = ASSISTANT_DEACTIVATE_HOUR_CEILING
  if (read != null) {
    try {
      raw = await read()
    } catch {
      raw = 'invalid'
    }
  }
  return assistantLimitMax(raw, ASSISTANT_DEACTIVATE_HOUR_CEILING)
}

/** One deactivation attempt. A max of 0 does not count. A refusal fails closed. */
export async function chargeDeactivateHour(
  limiter: AssistantLimiter,
  userId: number,
  max: number,
): Promise<boolean> {
  return limiter.allow(
    `user:mcp-deactivate:hour:${userId}`,
    max,
    ASSISTANT_DEACTIVATE_HOUR_WINDOW_MS,
  )
}
