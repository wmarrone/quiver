import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { PinLookupError, readPin, type PinAws } from './pinClients.js'
import {
  FIXTURE_COMMIT,
  FIXTURE_DIGEST,
  FIXTURE_TAG,
  fixtureSteadyText,
} from './deployedReleaseFixture.js'
import { ROLLOUT_CAP_MS, ROLLOUT_INTERVAL_MS, SENTINEL_DIGEST } from './targets.js'
import { waitForSteady } from './rolloutWait.js'
import { evaluatePin } from './pinCheck.js'

const IMAGE = `registry.example/quiver-sanitize@${FIXTURE_DIGEST}`

function aws(over: Partial<PinAws> = {}): PinAws & { images: number } {
  const state = { images: 0 }
  return Object.assign(state, {
    describeTaskDefinition: async () => ({ revision: '12', image: IMAGE }),
    getParameter: async () => fixtureSteadyText(),
    describeImages: async () => {
      state.images += 1
      return [`pinned-${FIXTURE_COMMIT}`, FIXTURE_TAG]
    },
    ...over,
  })
}

const clock = { now: () => 0, sleep: async () => undefined }

describe('readPin', () => {
  it('does not call DescribeImages for the sentinel or the bootstrap tag', async () => {
    const sentinel = aws({
      describeTaskDefinition: async () => ({
        revision: '1',
        image: `registry.example/quiver-sanitize@${SENTINEL_DIGEST}`,
      }),
    })
    const decision = await readPin(sentinel, clock)
    expect(decision.skippedImageLookup).toBe(true)
    expect(sentinel.images).toBe(0)
    expect(decision.decision.reason).toBe('pin_missing')

    const bootstrap = aws({
      describeTaskDefinition: async () => ({
        revision: '1',
        image: 'registry.example/quiver-sanitize:bootstrap',
      }),
    })
    const tagged = await readPin(bootstrap, clock)
    expect(bootstrap.images).toBe(0)
    expect(tagged.decision.reason).toBe('pin_missing')
  })

  it('does not call DescribeImages when the task image is the sentinel', async () => {
    const client = aws()
    const decision = await readPin(client, clock, {
      family: 'quiver-sanitize',
      revision: '12',
      image: `registry.example/quiver-sanitize@${SENTINEL_DIGEST}`,
      imageId: SENTINEL_DIGEST,
    })
    expect(client.images).toBe(0)
    expect(decision.decision.reason).toBe('pin_missing')
  })

  it('returns pin_missing when the image is unknown and lookup_failed after retries', async () => {
    const missing = aws({ describeImages: async () => null })
    const unknown = await readPin(missing, clock)
    expect(unknown.decision.reason).toBe('pin_missing')

    let calls = 0
    const failing = aws({
      describeImages: async () => {
        calls += 1
        throw new Error('throttled')
      },
    })
    await expect(readPin(failing, clock)).rejects.toBeInstanceOf(PinLookupError)
    expect(calls).toBe(3)

    const notFound = aws({
      describeImages: async () => {
        const error = new Error('missing')
        error.name = 'ImageNotFoundException'
        throw error
      },
    })
    const absent = await readPin(notFound, clock)
    expect(absent.decision.reason).toBe('pin_missing')
  })

  it('does not retry access denied', async () => {
    let calls = 0
    const denied = aws({
      getParameter: async () => {
        calls += 1
        const error = new Error('denied')
        error.name = 'AccessDeniedException'
        throw error
      },
    })
    await expect(readPin(denied, clock)).rejects.toBeInstanceOf(PinLookupError)
    expect(calls).toBe(1)
  })

  it('records lookup_failed when a call never returns', async () => {
    vi.useFakeTimers()
    try {
      const hung = aws({ describeTaskDefinition: () => new Promise(() => undefined) })
      const pending = readPin(hung, clock)
      const assertion = expect(pending).rejects.toBeInstanceOf(PinLookupError)
      await vi.advanceTimersByTimeAsync(30_000)
      await assertion
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('waitForSteady', () => {
  it('uses the later pin after the parameter leaves deploying', async () => {
    const later = `sha256:${'c'.repeat(64)}`
    let n = 0
    const read = async () => {
      n += 1
      const deploying = n < 3
      return evaluatePin({
        describedRevision: '12',
        describedImage: deploying ? IMAGE : `registry.example/quiver-sanitize@${later}`,
        parameterText: fixtureSteadyText(deploying ? 'deploying' : 'steady'),
        imageTags: [`pinned-${FIXTURE_COMMIT}`, FIXTURE_TAG],
        imageLookup: 'found',
      })
    }
    let now = 0
    const decision = await waitForSteady(read, {
      now: () => now,
      sleep: async (ms) => {
        expect(ms).toBe(ROLLOUT_INTERVAL_MS)
        now += ms
      },
    })
    expect(decision.outcome).toBe('allowed')
    expect(decision.digest).toBe(later)
    expect(decision.compared.wait_ms).toBe(String(ROLLOUT_INTERVAL_MS * 2))
    expect(n).toBe(3)

    now = 0
    const capped = await waitForSteady(
      async () =>
        evaluatePin({
          describedRevision: '12',
          describedImage: IMAGE,
          parameterText: fixtureSteadyText('deploying'),
          imageTags: [`pinned-${FIXTURE_COMMIT}`, FIXTURE_TAG],
          imageLookup: 'found',
        }),
      {
        now: () => now,
        sleep: async (ms) => {
          now += ms
        },
      },
    )
    expect(capped.reason).toBe('api_deploying')
    expect(now).toBeGreaterThanOrEqual(ROLLOUT_CAP_MS)
  })

  it('does not read the wait bounds from the environment', () => {
    const source = readFileSync(new URL('./rolloutWait.ts', import.meta.url), 'utf8')
    expect(source.includes('process.env')).toBe(false)
    expect(source.includes('ROLLOUT_INTERVAL_MS')).toBe(true)
    expect(source.includes('ROLLOUT_CAP_MS')).toBe(true)
  })
})
