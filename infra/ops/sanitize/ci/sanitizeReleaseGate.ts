/**
 * Whether a v* tag may promote the sanitize image. ECR, git, and Actions
 * results are injected. This module does not call AWS.
 */

const DIGEST = /^sha256:[0-9a-f]{64}$/
const CALVER = /^v[0-9]{4}\.[0-9]{2}\.[0-9]{2}\.[0-9]+$/
export const PINNED_TAG = /^pinned-[0-9a-f]{40}$/
const MARKER = 'Sanitize-Rollback: api-only'
const WORKFLOW = 'sanitize-image.yml'

export interface ReleasedImage {
  digest: string
  tags: readonly string[]
  revision: string | null
  sanitizeCommit: string | null
  attestations: readonly string[]
  repository: 'test' | 'prod'
  /** Set when inspect reported a different digest than the tag. */
  inspectedDigest?: string
}

export interface ActionsAttempt {
  path: string
  headSha: string
  branch: string
  event: string
  jobs: readonly { name: string; conclusion: string | null }[]
}

export interface GateInput {
  commit: string
  lookup: 'ok' | 'error'
  images: readonly ReleasedImage[]
  /** Key is `<runId>.<attempt>`. `'error'` is an Actions read failure. */
  attempts: Readonly<Record<string, ActionsAttempt | 'error'>>
  tagMessage: string
  /** `null` is a missing parameter. `'error'` is a failed read. */
  deployed: string | null | 'error'
  /** Null when ancestry was not run. */
  ancestryExit: number | null
}

export type GateResult =
  | { ok: true; rollback: false; digest: string; source: 'test' | 'prod' }
  | { ok: true; rollback: true; digest: null }
  | { ok: false; reason: string }

export interface ImageIdentity {
  digest: string | null
  revision: string | null
  sanitizeCommit: string | null
  attestations: string[]
}

/** A broken local check does not receive the sha- tag. */
export function shaTagAllowed(input: { fullOk: boolean; shortMismatch: boolean }): boolean {
  return input.fullOk && input.shortMismatch
}

export function assertDigest(value: string): string {
  if (!DIGEST.test(value)) throw new Error('digest_format')
  return value
}

function record(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function stringMap(value: unknown): Record<string, string> | null {
  const object = record(value)
  if (!object) return null
  const out: Record<string, string> = {}
  for (const [key, item] of Object.entries(object)) {
    if (typeof item === 'string') out[key] = item
  }
  return out
}

function configOf(raw: Record<string, unknown>): Record<string, unknown> | null {
  const image = record(raw.image) ?? record(raw.Image)
  const nested = image ? (record(image.config) ?? record(image.Config)) : null
  return nested ?? record(raw.config) ?? record(raw.Config) ?? raw
}

function manifestsOf(root: Record<string, unknown>): unknown[] {
  if (Array.isArray(root.manifests)) return root.manifests
  const manifest = record(root.manifest)
  if (manifest && Array.isArray(manifest.manifests)) return manifest.manifests
  return []
}

/** Labels and env from `imagetools inspect` JSON. Does not start a container. */
export function imageIdentity(raw: unknown): ImageIdentity {
  const root = record(raw) ?? {}
  const config = configOf(root) ?? {}
  const labels = stringMap(config.Labels) ?? stringMap(config.labels) ?? {}
  const env = config.Env ?? config.env
  const commitLine = Array.isArray(env)
    ? env.find((item) => typeof item === 'string' && item.startsWith('SANITIZE_COMMIT='))
    : undefined
  const attestations: string[] = []
  for (const manifest of manifestsOf(root)) {
    const item = record(manifest)
    if (!item) continue
    const annotations = stringMap(item.annotations) ?? {}
    const platform = record(item.platform)
    const type = annotations['vnd.docker.reference.type'] ?? ''
    const attestation =
      type === 'attestation' ||
      type.startsWith('attestation-') ||
      platform?.architecture === 'unknown'
    const digest = typeof item.digest === 'string' ? item.digest : null
    if (attestation && digest) attestations.push(digest)
  }
  const manifest = record(root.manifest)
  const digest =
    (typeof root.digest === 'string' ? root.digest : null) ??
    (typeof manifest?.digest === 'string' ? manifest.digest : null)
  return {
    digest,
    revision: labels['org.opencontainers.image.revision'] ?? null,
    sanitizeCommit:
      typeof commitLine === 'string' ? commitLine.slice('SANITIZE_COMMIT='.length) : null,
    attestations,
  }
}

/** `sha-` candidates live in the test repository. Prod inspects this commit's `pinned-` tag, or a `v*` image that has no `pinned-` tag yet. */
export function relevantTags(
  commit: string,
  repository: 'test' | 'prod',
  tags: readonly string[],
): boolean {
  if (repository === 'test')
    return tags.some((tag) => new RegExp(`^sha-${commit}-r\\d+\\.\\d+$`).test(tag))
  if (tags.includes(`pinned-${commit}`)) return true
  if (tags.some((tag) => PINNED_TAG.test(tag))) return false
  return tags.some((tag) => CALVER.test(tag))
}

export function pinnedCommitFromTags(tags: readonly string[]): string | null {
  const hits = tags.filter((tag) => PINNED_TAG.test(tag))
  if (hits.length !== 1) return null
  return hits[0].slice('pinned-'.length)
}

export function pinnedCommitFromTagJson(raw: string | undefined): string | null {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    return pinnedCommitFromTags(parsed.filter((item): item is string => typeof item === 'string'))
  } catch {
    return null
  }
}

export interface ListedImage {
  digest: string
  tags: readonly string[]
}

/** Which listed images this commit can use, and which sha- runs verify must load. */
export function bindListedImages(input: {
  commit: string
  repository: 'test' | 'prod'
  listed: readonly ListedImage[]
  inspect: (digest: string) => ImageIdentity | null
}): { images: ReleasedImage[]; runs: { runId: number; attempt: number }[] } {
  const images: ReleasedImage[] = []
  const runs: { runId: number; attempt: number }[] = []
  const shaTag = new RegExp(`^sha-${input.commit}-r(\\d+)\\.(\\d+)$`)
  for (const item of input.listed) {
    if (!relevantTags(input.commit, input.repository, item.tags)) continue
    const identity = input.inspect(item.digest)
    const seen = identity?.digest ?? null
    images.push({
      digest: item.digest,
      tags: item.tags,
      repository: input.repository,
      revision: identity?.revision ?? null,
      sanitizeCommit: identity?.sanitizeCommit ?? null,
      attestations: identity?.attestations ?? [],
      ...(seen !== null && seen !== item.digest ? { inspectedDigest: seen } : {}),
    })
    if (input.repository !== 'test') continue
    for (const tag of item.tags) {
      const match = shaTag.exec(tag)
      if (!match?.[1] || !match[2]) continue
      runs.push({ runId: Number(match[1]), attempt: Number(match[2]) })
    }
  }
  return { images, runs }
}

/** A prod listing failure still allows the test-repo candidate. No test image and no prod list fails closed. */
export function releaseLookup(input: {
  test: 'ok' | 'error'
  prod: 'ok' | 'error'
  images: readonly ReleasedImage[]
}): 'ok' | 'error' {
  if (input.test === 'error') return 'error'
  if (input.prod === 'error' && !input.images.some((image) => image.repository === 'test'))
    return 'error'
  return 'ok'
}

export function sourceRepository(
  source: string,
): 'quiver-sanitize-test' | 'quiver-sanitize' | null {
  if (source === 'test') return 'quiver-sanitize-test'
  if (source === 'prod') return 'quiver-sanitize'
  return null
}

/**
 * The marker is the annotated tag object's message. A lightweight tag, or a
 * tag object that peels to a different commit, fails closed.
 */
export function annotatedTagMessage(
  kind: string,
  peeledCommit: string,
  expectedCommit: string,
  objectText: string,
): { ok: true; message: string } | { ok: false; reason: 'lightweight_tag' | 'tag_commit' } {
  if (kind !== 'tag' || !objectText.includes('\n\n'))
    return { ok: false, reason: 'lightweight_tag' }
  if (peeledCommit !== expectedCommit) return { ok: false, reason: 'tag_commit' }
  return { ok: true, message: objectText.slice(objectText.indexOf('\n\n') + 2) }
}

interface ShaHit {
  image: ReleasedImage
  runId: number
  attempt: number
}

function shaHits(input: GateInput): ShaHit[] {
  const hits: ShaHit[] = []
  const pattern = new RegExp(`^sha-${input.commit}-r(\\d+)\\.(\\d+)$`)
  for (const image of input.images) {
    if (image.repository !== 'test') continue
    for (const tag of image.tags) {
      const match = pattern.exec(tag)
      if (!match) continue
      hits.push({ image, runId: Number(match[1]), attempt: Number(match[2]) })
    }
  }
  hits.sort((left, right) => right.runId - left.runId || right.attempt - left.attempt)
  return hits
}

function workflowFile(path: string): boolean {
  return path === WORKFLOW || path.endsWith(`/${WORKFLOW}`)
}

function verifyWinner(input: GateInput, hit: ShaHit): GateResult {
  const attempt = input.attempts[`${hit.runId}.${hit.attempt}`]
  if (attempt === undefined || attempt === 'error') return { ok: false, reason: 'actions_error' }
  if (!workflowFile(attempt.path)) return { ok: false, reason: 'wrong_workflow' }
  if (attempt.headSha !== input.commit) return { ok: false, reason: 'head_sha' }
  if (attempt.branch !== 'master') return { ok: false, reason: 'branch' }
  if (attempt.event !== 'push' && attempt.event !== 'workflow_dispatch') {
    return { ok: false, reason: 'event' }
  }
  for (const name of ['sanitize-integration', 'sanitize-build']) {
    const job = attempt.jobs.find((item) => item.name === name)
    if (job?.conclusion !== 'success') return { ok: false, reason: 'job_failed' }
  }
  const image = hit.image
  if (image.inspectedDigest !== undefined && image.inspectedDigest !== image.digest) {
    return { ok: false, reason: 'digest_mismatch' }
  }
  const label = image.revision === input.commit
  const env = image.sanitizeCommit === input.commit
  if (label && !env) return { ok: false, reason: 'label_only' }
  if (!label || !env) return { ok: false, reason: 'revision_mismatch' }
  return { ok: true, rollback: false, digest: image.digest, source: 'test' }
}

function fallback(input: GateInput): GateResult {
  const pinned = `pinned-${input.commit}`
  const chosen: ReleasedImage[] = []
  for (const image of input.images) {
    if (image.repository !== 'prod') continue
    const exactPinned = image.tags.includes(pinned)
    const priorRelease =
      image.tags.some((tag) => CALVER.test(tag)) &&
      image.revision === input.commit &&
      image.sanitizeCommit === input.commit
    if (!exactPinned && !priorRelease) continue
    chosen.push(image)
  }
  const digests = new Set(chosen.map((image) => image.digest))
  if (digests.size > 1) return { ok: false, reason: 'two_fallback_digests' }
  if (chosen.length === 0) return { ok: false, reason: 'no_image' }
  if (chosen.some((image) => image.attestations.length === 0)) {
    return { ok: false, reason: 'no_attestation' }
  }
  const digest = chosen[0].digest
  return { ok: true, rollback: false, digest, source: 'prod' }
}

export function markerPresent(message: string): boolean {
  return message.split('\n').includes(MARKER)
}

function deployedCommit(input: GateInput): { commit: string } | GateResult {
  if (input.deployed === 'error' || input.deployed === null) {
    return { ok: false, reason: 'deployed_missing' }
  }
  if (input.deployed === 'unset') return { ok: false, reason: 'deployed_unset' }
  const match = /^(?:deploying|steady) ([0-9a-f]{40}) v[0-9]{4}\.[0-9]{2}\.[0-9]{2}\.[0-9]+$/.exec(
    input.deployed,
  )
  if (!match?.[1]) return { ok: false, reason: 'deployed_malformed' }
  return { commit: match[1] }
}

function withMarker(input: GateInput, image: GateResult): GateResult {
  if (!markerPresent(input.tagMessage)) return image
  if (input.lookup === 'error') return { ok: false, reason: 'ecr_error' }
  const deployed = deployedCommit(input)
  if ('ok' in deployed) return deployed
  if (image.ok && !image.rollback) return { ok: false, reason: 'marker_with_image' }
  if (!image.ok && image.reason !== 'no_image') return image
  if (input.ancestryExit === 0) return { ok: true, rollback: true, digest: null }
  if (input.ancestryExit === 1) return { ok: false, reason: 'forward_commit' }
  return { ok: false, reason: 'ancestry_failed' }
}

/** Primary sha- tag, then attestation fallback, then the Q12 marker. */
export function decideRelease(input: GateInput): GateResult {
  if (!/^[0-9a-f]{40}$/.test(input.commit)) return { ok: false, reason: 'commit' }
  if (input.lookup === 'error' && !markerPresent(input.tagMessage)) {
    return { ok: false, reason: 'ecr_error' }
  }
  const hits = input.lookup === 'error' ? [] : shaHits(input)
  const image = hits.length === 0 ? fallback(input) : verifyWinner(input, hits[0] as ShaHit)
  return withMarker(input, image)
}

export interface ExistingTag {
  tag: string
  /** Null when the tag is absent. A present tag carries its digest. */
  digest: string | null
}

/** Tags are immutable. Already-correct tags are not created again. */
export function promotePlan(
  verifiedDigest: string,
  tags: readonly ExistingTag[],
): { create: string[] } | { reason: 'digest_mismatch' } {
  const create: string[] = []
  for (const tag of tags) {
    if (tag.digest === null) create.push(tag.tag)
    else if (tag.digest !== verifiedDigest) return { reason: 'digest_mismatch' }
  }
  return { create }
}
