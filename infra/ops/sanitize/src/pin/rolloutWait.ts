import { type PinDecision } from './pinCheck.js'
import { ROLLOUT_CAP_MS, ROLLOUT_INTERVAL_MS } from './targets.js'
import type { PinClock } from './pinClients.js'

/**
 * Start re-runs the whole pin check while the parameter says `deploying`.
 * The interval and the cap are the constants. Nothing reads an environment value.
 */
export async function waitForSteady(
  read: () => Promise<PinDecision>,
  clock: PinClock,
): Promise<PinDecision> {
  const started = clock.now()
  let waited = 0
  let decision = await read()
  while (decision.reason === 'api_deploying' && clock.now() - started < ROLLOUT_CAP_MS) {
    await clock.sleep(ROLLOUT_INTERVAL_MS)
    waited += ROLLOUT_INTERVAL_MS
    decision = await read()
    decision = { ...decision, compared: { ...decision.compared, wait_ms: String(waited) } }
  }
  return decision
}
