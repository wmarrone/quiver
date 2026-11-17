import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'

const DIR = '/tmp/qvr188-s1-isolation'

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Both proof files must be inside this function before either touches the marker. */
export async function waitForBothWorkers(): Promise<void> {
  mkdirSync(DIR, { recursive: true })
  const pool = process.env.VITEST_POOL_ID
  if (pool == null || !/^[1-9][0-9]*$/.test(pool)) {
    throw new Error('VITEST_POOL_ID is missing')
  }
  writeFileSync(`${DIR}/pool-${pool}`, '1')
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    const ids = new Set(readdirSync(DIR).filter((name) => name.startsWith('pool-')))
    if (ids.size >= 2) return
    await sleep(50)
  }
  throw new Error('isolation files did not overlap on two workers')
}

export async function markWritten(): Promise<void> {
  writeFileSync(`${DIR}/marker-written`, '1')
}

export async function waitForMarker(): Promise<void> {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    if (existsSync(`${DIR}/marker-written`)) return
    await sleep(50)
  }
  throw new Error('worker marker was not written')
}
