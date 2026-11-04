import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FIXTURE_COMMIT, FIXTURE_TAG } from '../src/pin/deployedReleaseFixture.js'
import { SENTINEL_DIGEST } from '../src/pin/targets.js'
import {
  annotatedTagMessage,
  assertDigest,
  bindListedImages,
  decideRelease,
  imageIdentity,
  PINNED_TAG,
  pinnedCommitFromTagJson,
  promotePlan,
  relevantTags,
  releaseLookup,
  shaTagAllowed,
  sourceRepository,
  type ActionsAttempt,
  type GateInput,
  type ReleasedImage,
} from './sanitizeReleaseGate.js'

const COMMIT = 'a'.repeat(40)
const OTHER = 'c'.repeat(40)
const DIGEST = `sha256:${'b'.repeat(64)}`
const OTHER_DIGEST = `sha256:${'d'.repeat(64)}`

function image(over: Partial<ReleasedImage> = {}): ReleasedImage {
  return {
    digest: DIGEST,
    tags: [`sha-${COMMIT}-r10.1`],
    revision: COMMIT,
    sanitizeCommit: COMMIT,
    attestations: [],
    repository: 'test',
    ...over,
  }
}

function attempt(over: Partial<ActionsAttempt> = {}): ActionsAttempt {
  return {
    path: '.github/workflows/sanitize-image.yml',
    headSha: COMMIT,
    branch: 'master',
    event: 'push',
    jobs: [
      { name: 'sanitize-integration', conclusion: 'success' },
      { name: 'sanitize-build', conclusion: 'success' },
    ],
    ...over,
  }
}

function input(over: Partial<GateInput> = {}): GateInput {
  return {
    commit: COMMIT,
    lookup: 'ok',
    images: [image()],
    attempts: { '10.1': attempt() },
    tagMessage: '',
    deployed: `steady ${OTHER} v2026.11.04.1`,
    ancestryExit: null,
    ...over,
  }
}

describe('decideRelease', () => {
  it('accepts the highest sha- run and then its attempt', () => {
    const lower = image({ digest: OTHER_DIGEST, tags: [`sha-${COMMIT}-r9.5`] })
    const higherAttempt = image({ digest: DIGEST, tags: [`sha-${COMMIT}-r10.2`] })
    const result = decideRelease(
      input({
        images: [lower, image({ tags: [`sha-${COMMIT}-r10.1`] }), higherAttempt],
        attempts: {
          '9.5': attempt(),
          '10.1': attempt(),
          '10.2': attempt({ event: 'workflow_dispatch' }),
        },
      }),
    )
    expect(result).toEqual({ ok: true, rollback: false, digest: DIGEST, source: 'test' })
  })

  it('fails closed when no image exists', () => {
    expect(decideRelease(input({ images: [] })).ok).toBe(false)
    expect(decideRelease(input({ images: [] }))).toEqual({ ok: false, reason: 'no_image' })
  })

  it('rejects a digest that inspect did not confirm', () => {
    const result = decideRelease(input({ images: [image({ inspectedDigest: OTHER_DIGEST })] }))
    expect(result).toEqual({ ok: false, reason: 'digest_mismatch' })
  })

  it('rejects a revision label that is not the tag commit', () => {
    expect(
      decideRelease(input({ images: [image({ revision: OTHER, sanitizeCommit: COMMIT })] })),
    ).toEqual({ ok: false, reason: 'revision_mismatch' })
    expect(
      decideRelease(input({ images: [image({ revision: OTHER, sanitizeCommit: OTHER })] })),
    ).toEqual({ ok: false, reason: 'revision_mismatch' })
  })

  it('rejects a label-only match', () => {
    expect(decideRelease(input({ images: [image({ sanitizeCommit: null })] }))).toEqual({
      ok: false,
      reason: 'label_only',
    })
  })

  it('fails closed on an ECR error', () => {
    expect(decideRelease(input({ lookup: 'error' }))).toEqual({ ok: false, reason: 'ecr_error' })
  })

  it('rejects a different workflow, branch, event, head, or failed job', () => {
    expect(
      decideRelease(input({ attempts: { '10.1': attempt({ path: 'deploy-test.yml' }) } })),
    ).toEqual({ ok: false, reason: 'wrong_workflow' })
    expect(decideRelease(input({ attempts: { '10.1': attempt({ headSha: OTHER }) } }))).toEqual({
      ok: false,
      reason: 'head_sha',
    })
    expect(decideRelease(input({ attempts: { '10.1': attempt({ branch: 'feature' }) } }))).toEqual({
      ok: false,
      reason: 'branch',
    })
    expect(
      decideRelease(input({ attempts: { '10.1': attempt({ event: 'pull_request' }) } })),
    ).toEqual({ ok: false, reason: 'event' })
    expect(
      decideRelease(
        input({
          attempts: {
            '10.1': attempt({
              jobs: [
                { name: 'sanitize-integration', conclusion: 'failure' },
                { name: 'sanitize-build', conclusion: 'success' },
              ],
            }),
          },
        }),
      ),
    ).toEqual({ ok: false, reason: 'job_failed' })
    expect(decideRelease(input({ attempts: {} }))).toEqual({ ok: false, reason: 'actions_error' })
    expect(decideRelease(input({ attempts: { '10.1': 'error' } }))).toEqual({
      ok: false,
      reason: 'actions_error',
    })
  })

  it('accepts a workflow_dispatch on master', () => {
    const result = decideRelease(
      input({ attempts: { '10.1': attempt({ event: 'workflow_dispatch' }) } }),
    )
    expect(result).toEqual({ ok: true, rollback: false, digest: DIGEST, source: 'test' })
  })

  it('falls back only when the image carries an attestation', () => {
    const pinned = image({
      tags: [`pinned-${COMMIT}`],
      attestations: ['sha256:attestation'],
      repository: 'prod',
    })
    expect(decideRelease(input({ images: [pinned] }))).toEqual({
      ok: true,
      rollback: false,
      digest: DIGEST,
      source: 'prod',
    })
    const prior = image({
      digest: OTHER_DIGEST,
      tags: ['v2026.11.03.1'],
      attestations: ['sha256:attestation'],
      repository: 'prod',
    })
    expect(decideRelease(input({ images: [prior] }))).toEqual({
      ok: true,
      rollback: false,
      digest: OTHER_DIGEST,
      source: 'prod',
    })
    expect(decideRelease(input({ images: [{ ...pinned, attestations: [] }] }))).toEqual({
      ok: false,
      reason: 'no_attestation',
    })
    expect(
      decideRelease(
        input({
          images: [pinned, { ...prior, attestations: ['sha256:other'] }],
        }),
      ),
    ).toEqual({ ok: false, reason: 'two_fallback_digests' })
    expect(PINNED_TAG.test(`pinned-${'a'.repeat(39)}`)).toBe(false)
    expect(PINNED_TAG.test(`pinned-${'a'.repeat(41)}`)).toBe(false)
    expect(PINNED_TAG.test(`pinned-${COMMIT}`)).toBe(true)
  })

  it('ships an API-only rollback when the marker has no image and the commit is an ancestor', () => {
    const result = decideRelease(
      input({
        images: [],
        tagMessage: 'Sanitize-Rollback: api-only',
        deployed: `deploying ${OTHER} v2026.11.04.1`,
        ancestryExit: 0,
      }),
    )
    expect(result).toEqual({ ok: true, rollback: true, digest: null })
  })

  it('rejects a marker when an image exists, the commit is forward, or ancestry is unknown', () => {
    expect(decideRelease(input({ tagMessage: 'note\nSanitize-Rollback: api-only\n' }))).toEqual({
      ok: false,
      reason: 'marker_with_image',
    })
    expect(
      decideRelease(
        input({
          images: [],
          tagMessage: 'Sanitize-Rollback: api-only',
          ancestryExit: 1,
        }),
      ),
    ).toEqual({ ok: false, reason: 'forward_commit' })
    expect(
      decideRelease(
        input({
          images: [],
          tagMessage: 'Sanitize-Rollback: api-only',
          ancestryExit: 2,
        }),
      ),
    ).toEqual({ ok: false, reason: 'ancestry_failed' })
    expect(
      decideRelease(
        input({
          images: [],
          tagMessage: 'Sanitize-Rollback: api-only',
          ancestryExit: null,
        }),
      ),
    ).toEqual({ ok: false, reason: 'ancestry_failed' })
  })

  it('rejects a marker when the parameter is unset, missing, or malformed', () => {
    const marker = 'Sanitize-Rollback: api-only'
    expect(decideRelease(input({ images: [], tagMessage: marker, deployed: 'unset' }))).toEqual({
      ok: false,
      reason: 'deployed_unset',
    })
    expect(decideRelease(input({ images: [], tagMessage: marker, deployed: null }))).toEqual({
      ok: false,
      reason: 'deployed_missing',
    })
    expect(decideRelease(input({ images: [], tagMessage: marker, deployed: 'error' }))).toEqual({
      ok: false,
      reason: 'deployed_missing',
    })
    expect(
      decideRelease(input({ images: [], tagMessage: marker, deployed: 'steady nope tag' })),
    ).toEqual({ ok: false, reason: 'deployed_malformed' })
    expect(decideRelease(input({ lookup: 'error', tagMessage: marker }))).toEqual({
      ok: false,
      reason: 'ecr_error',
    })
  })

  it('rejects a commit that is not 40 hex', () => {
    expect(decideRelease(input({ commit: 'abc' }))).toEqual({ ok: false, reason: 'commit' })
  })
})

describe('image identity and promotion', () => {
  it('reads the revision label, the commit env, and attestation manifests', () => {
    const identity = imageIdentity({
      digest: DIGEST,
      image: {
        config: {
          Labels: { 'org.opencontainers.image.revision': COMMIT },
          Env: [`SANITIZE_COMMIT=${COMMIT}`, 'PATH=/usr/bin'],
        },
      },
      manifests: [
        { digest: 'sha256:image', platform: { architecture: 'amd64' } },
        {
          digest: 'sha256:attestation',
          annotations: { 'vnd.docker.reference.type': 'attestation' },
        },
        { digest: 'sha256:unknown', platform: { architecture: 'unknown' } },
        { digest: 12 },
        'skip',
      ],
    })
    expect(identity.revision).toBe(COMMIT)
    expect(identity.sanitizeCommit).toBe(COMMIT)
    expect(identity.attestations).toEqual(['sha256:attestation', 'sha256:unknown'])
    expect(imageIdentity({ config: { labels: {}, env: [] } }).revision).toBeNull()
    expect(imageIdentity(null).digest).toBeNull()

    const buildx = imageIdentity(
      JSON.parse(
        readFileSync(new URL('./fixtures/imagetools-inspect.json', import.meta.url), 'utf8'),
      ),
    )
    expect(buildx.digest).toBe(DIGEST)
    expect(buildx.revision).toBe(COMMIT)
    expect(buildx.sanitizeCommit).toBe(COMMIT)
    expect(buildx.attestations).toEqual([`sha256:${'a'.repeat(64)}`])
  })

  it('reads an annotated tag message and ignores the other repository', () => {
    const objectText = `object ${COMMIT}\ntype commit\ntag v2026.11.04.1\n\nSanitize-Rollback: api-only\n`
    expect(annotatedTagMessage('tag', COMMIT, COMMIT, objectText)).toEqual({
      ok: true,
      message: 'Sanitize-Rollback: api-only\n',
    })
    expect(annotatedTagMessage('commit', COMMIT, COMMIT, 'commit message')).toEqual({
      ok: false,
      reason: 'lightweight_tag',
    })
    expect(annotatedTagMessage('tag', OTHER, COMMIT, objectText)).toEqual({
      ok: false,
      reason: 'tag_commit',
    })
    expect(relevantTags(COMMIT, 'test', [`sha-${COMMIT}-r1.1`, 'latest'])).toBe(true)
    expect(relevantTags(COMMIT, 'prod', [`sha-${COMMIT}-r1.1`])).toBe(false)
    expect(relevantTags(COMMIT, 'prod', [`pinned-${COMMIT}`])).toBe(true)
    expect(relevantTags(COMMIT, 'prod', ['v2026.11.04.1'])).toBe(true)
    expect(relevantTags(COMMIT, 'prod', [`pinned-${OTHER}`, 'v2026.11.04.1'])).toBe(false)
    expect(sourceRepository('test')).toBe('quiver-sanitize-test')
    expect(sourceRepository('prod')).toBe('quiver-sanitize')
    expect(sourceRepository('other')).toBeNull()
    const prodSha = image({ repository: 'prod', tags: [`sha-${COMMIT}-r10.1`] })
    expect(decideRelease(input({ images: [prodSha] }))).toEqual({ ok: false, reason: 'no_image' })
    const bound = bindListedImages({
      commit: COMMIT,
      repository: 'test',
      listed: [
        { digest: DIGEST, tags: [`sha-${COMMIT}-r10.1`, 'latest'] },
        { digest: OTHER_DIGEST, tags: ['latest'] },
      ],
      inspect: () => ({
        digest: DIGEST,
        revision: COMMIT,
        sanitizeCommit: COMMIT,
        attestations: [],
      }),
    })
    expect(bound.images.map((item) => item.digest)).toEqual([DIGEST])
    expect(bound.runs).toEqual([{ runId: 10, attempt: 1 }])
    expect(releaseLookup({ test: 'error', prod: 'ok', images: bound.images })).toBe('error')
    expect(releaseLookup({ test: 'ok', prod: 'error', images: bound.images })).toBe('ok')
    expect(releaseLookup({ test: 'ok', prod: 'error', images: [] })).toBe('error')
    expect(pinnedCommitFromTagJson(JSON.stringify([`pinned-${COMMIT}`, 'v2026.11.04.1']))).toBe(
      COMMIT,
    )
    expect(
      pinnedCommitFromTagJson(JSON.stringify([`pinned-${COMMIT}`, `pinned-${OTHER}`])),
    ).toBeNull()
    expect(pinnedCommitFromTagJson('not-json')).toBeNull()
  })

  it('creates a missing tag and skips a tag already on the verified digest', () => {
    expect(
      promotePlan(DIGEST, [
        { tag: FIXTURE_TAG, digest: DIGEST },
        { tag: `pinned-${FIXTURE_COMMIT}`, digest: DIGEST },
      ]),
    ).toEqual({ create: [] })
    const created = promotePlan(DIGEST, [
      { tag: FIXTURE_TAG, digest: null },
      { tag: `pinned-${COMMIT}`, digest: DIGEST },
    ])
    expect(created).toEqual({ create: [FIXTURE_TAG] })
    expect(promotePlan(DIGEST, [{ tag: FIXTURE_TAG, digest: OTHER_DIGEST }])).toEqual({
      reason: 'digest_mismatch',
    })
    expect(shaTagAllowed({ fullOk: true, shortMismatch: true })).toBe(true)
    expect(shaTagAllowed({ fullOk: false, shortMismatch: true })).toBe(false)
    expect(shaTagAllowed({ fullOk: true, shortMismatch: false })).toBe(false)
    expect(() => assertDigest('sha256:nope')).toThrow(/digest_format/)
    expect(assertDigest(DIGEST)).toBe(DIGEST)
    expect(assertDigest(SENTINEL_DIGEST)).toBe(SENTINEL_DIGEST)
  })
})

function acceptanceRows(markdown: string): Map<string, string> {
  const rows = new Map<string, string>()
  for (const line of markdown.split('\n')) {
    if (!line.startsWith('|')) continue
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim())
    if (cells.length < 2 || cells[0] === 'Criterion' || cells[0].startsWith('-')) continue
    rows.set(cells[0], cells[1])
  }
  return rows
}

describe('acceptance map', () => {
  it('names the fixture for each criterion this change claims', () => {
    const rows = acceptanceRows(
      readFileSync(new URL('./acceptance-map.md', import.meta.url), 'utf8'),
    )
    for (const row of [
      'AC 5',
      'AC 8',
      'AC 11',
      'AC 13',
      'AC 14',
      'AC 15',
      'AC 19',
      'AC 24',
      'AC 26',
      'AC 28',
      'AC 33',
      'AC 39',
    ]) {
      expect(rows.has(row), row).toBe(true)
    }
    for (const live of ['AC 3', 'AC 6', 'AC 21', 'AC 32']) {
      expect(rows.get(live), live).toBe('live run')
    }
  })
})
