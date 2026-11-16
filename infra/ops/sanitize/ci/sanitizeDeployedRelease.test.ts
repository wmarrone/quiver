import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { deployedReleaseText } from '../src/pin/deployedRelease.js'
import type { SteadyDeployment } from '../src/pin/steadyWrite.js'
import {
  pinRelease,
  writeDeploying,
  writeSteady,
  type ParameterIo,
  type PinIo,
} from './sanitizeDeployedRelease.js'

const COMMIT = 'a'.repeat(40)
const OTHER = 'c'.repeat(40)
const TAG = 'v2026.11.04.1'
const DIGEST = `sha256:${'b'.repeat(64)}`

function store(current: string | null | 'throw'): ParameterIo & { puts: string[] } {
  const puts: string[] = []
  return {
    puts,
    get: async () => {
      if (current === 'throw') throw new Error('denied')
      return current
    },
    put: async (value) => {
      puts.push(value)
    },
  }
}

function deployment(over: Partial<SteadyDeployment> = {}): SteadyDeployment {
  return {
    status: 'PRIMARY',
    rollout: 'COMPLETED',
    taskDefinition: 'quiver-api:4',
    quiverCommitSha: COMMIT,
    ...over,
  }
}

describe('writeDeploying', () => {
  it('puts nothing when the parameter is missing or the read fails', async () => {
    const missing = store(null)
    expect(await writeDeploying(missing, COMMIT, TAG)).toEqual({
      ok: false,
      reason: 'parameter_missing',
    })
    expect(missing.puts).toEqual([])
    const failed = store('throw')
    expect(await writeDeploying(failed, COMMIT, TAG)).toEqual({ ok: false, reason: 'read_error' })
    expect(failed.puts).toEqual([])
  })

  it('writes deploying over the placeholder and leaves a matching value alone', async () => {
    const first = store('unset')
    expect(await writeDeploying(first, COMMIT, TAG)).toEqual({ ok: true, wrote: true })
    expect(first.puts).toEqual([deployedReleaseText('deploying', COMMIT, TAG)])
    const again = store(deployedReleaseText('deploying', COMMIT, TAG))
    expect(await writeDeploying(again, COMMIT, TAG)).toEqual({ ok: true, wrote: false })
    expect(again.puts).toEqual([])
    const next = store(deployedReleaseText('steady', OTHER, 'v2026.11.03.1'))
    expect((await writeDeploying(next, COMMIT, TAG)).ok).toBe(true)
    expect(next.puts).toEqual([deployedReleaseText('deploying', COMMIT, TAG)])
    const redeploy = store(deployedReleaseText('steady', COMMIT, TAG))
    expect(await writeDeploying(redeploy, COMMIT, TAG)).toEqual({ ok: true, wrote: true })
    expect(redeploy.puts).toEqual([deployedReleaseText('deploying', COMMIT, TAG)])
    const bad = store('steady nope tag')
    expect(await writeDeploying(bad, COMMIT, TAG)).toEqual({ ok: false, reason: 'malformed' })
    expect(bad.puts).toEqual([])
  })
})

describe('writeSteady', () => {
  it('writes steady only when the current value is deploying for this release', async () => {
    const allowed = store(deployedReleaseText('deploying', COMMIT, TAG))
    expect(await writeSteady(allowed, COMMIT, TAG, 'quiver-api:4', deployment())).toEqual({
      ok: true,
      wrote: true,
    })
    expect(allowed.puts).toEqual([deployedReleaseText('steady', COMMIT, TAG)])
    const already = store(deployedReleaseText('steady', COMMIT, TAG))
    expect(await writeSteady(already, COMMIT, TAG, 'quiver-api:4', deployment())).toEqual({
      ok: true,
      wrote: false,
    })
    expect(already.puts).toEqual([])
    const refused = store(deployedReleaseText('deploying', COMMIT, TAG))
    expect(await writeSteady(refused, COMMIT, TAG, 'quiver-api:9', deployment())).toEqual({
      ok: false,
      reason: 'steady_refused',
    })
    expect(refused.puts).toEqual([])
    const other = store('ignored')
    expect(await writeSteady(other, COMMIT, TAG, 'quiver-api:4', deployment())).toEqual({
      ok: false,
      reason: 'parameter_not_steady',
    })
    expect(other.puts).toEqual([])
    const failed = store('throw')
    expect(await writeSteady(failed, COMMIT, TAG, 'quiver-api:4', deployment())).toEqual({
      ok: false,
      reason: 'read_error',
    })
    expect(failed.puts).toEqual([])
  })
})

describe('pinRelease', () => {
  it('makes zero creates and zero puts when the parameter is not this steady release', async () => {
    const cases = [
      { current: 'error' as const, reason: 'read_error' },
      { current: null, reason: 'parameter_missing' },
      { current: 'unset', reason: 'parameter_not_steady' },
      { current: 'nope', reason: 'parameter_malformed' },
      { current: deployedReleaseText('deploying', COMMIT, TAG), reason: 'parameter_not_steady' },
      { current: deployedReleaseText('steady', OTHER, TAG), reason: 'parameter_commit_differs' },
      {
        current: deployedReleaseText('steady', COMMIT, 'v2026.11.03.1'),
        reason: 'parameter_tag_differs',
      },
    ]
    for (const item of cases) {
      const calls: string[] = []
      const io: PinIo = {
        get: async () => {
          calls.push('get')
          return item.current
        },
        existingTags: async () => {
          calls.push('describe')
          return []
        },
        createTag: async () => {
          calls.push('create')
        },
        put: async () => {
          calls.push('put')
        },
      }
      expect(await pinRelease(io, { commit: COMMIT, tag: TAG, verifiedDigest: DIGEST })).toEqual({
        ok: false,
        reason: item.reason,
      })
      expect(calls).toEqual(['get'])
    }
  })

  it('creates only a missing tag and skips tags already on the digest', async () => {
    const created: string[] = []
    const calls: string[] = []
    const result = await pinRelease(
      {
        get: async () => {
          calls.push('get')
          return deployedReleaseText('steady', COMMIT, TAG)
        },
        existingTags: async () => {
          calls.push('describe')
          return [
            { tag: TAG, digest: DIGEST },
            { tag: `pinned-${COMMIT}`, digest: null },
          ]
        },
        createTag: async (tag) => {
          calls.push('create')
          created.push(tag)
        },
        put: async () => {
          calls.push('put')
        },
      },
      { commit: COMMIT, tag: TAG, verifiedDigest: DIGEST },
    )
    expect(result).toEqual({ ok: true, created: [`pinned-${COMMIT}`] })
    expect(created).toEqual([`pinned-${COMMIT}`])
    expect(calls).toEqual(['get', 'describe', 'create'])
    const again = await pinRelease(
      {
        get: async () => deployedReleaseText('steady', COMMIT, TAG),
        existingTags: async () => [
          { tag: TAG, digest: DIGEST },
          { tag: `pinned-${COMMIT}`, digest: DIGEST },
        ],
        createTag: async () => {
          throw new Error('created')
        },
        put: async () => {
          throw new Error('put')
        },
      },
      { commit: COMMIT, tag: TAG, verifiedDigest: DIGEST },
    )
    expect(again).toEqual({ ok: true, created: [] })
  })
})

describe('the writer imports the pin decisions', () => {
  it('does not copy steadyWriteDecision or the parameter parser', () => {
    const source = readFileSync(new URL('./sanitizeDeployedRelease.ts', import.meta.url), 'utf8')
    expect(source).toContain("from '../src/pin/steadyWrite.js'")
    expect(source).toContain("from '../src/pin/deployedRelease.js'")
    expect(source).not.toContain('function steadyWriteDecision')
    expect(source).not.toContain('function parseDeployedRelease')
    expect(source).not.toContain('function deployedReleaseText')
  })
})
