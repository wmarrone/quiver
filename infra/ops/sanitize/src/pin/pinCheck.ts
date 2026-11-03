import { parseDeployedRelease } from './deployedRelease.js'
import { comparedOf, type Compared, type PinReason } from './reasons.js'
import { BOOTSTRAP_TAG, RUN_FAMILY, SANITIZE_REPOSITORY, SENTINEL_DIGEST } from './targets.js'

const DIGEST = /^sha256:[0-9a-f]{64}$/
const REVISION_DIGITS = /^\d+$/

export interface TaskPinView {
  family: string | null
  revision: string | null
  image: string | null
  imageId: string | null
}

export interface EvaluatePinInput {
  /** Latest ACTIVE revision, digits only, or null when there is none. */
  describedRevision: string | null
  /** Image reference on that revision. */
  describedImage: string | null
  parameterText: string | null
  /** Null when DescribeImages was not called or the image was not found. */
  imageTags: readonly string[] | null
  imageLookup: 'skipped' | 'found' | 'missing'
  /** Present on the task. Absent on start. */
  task?: TaskPinView
  waitMs?: number
}

export interface PinDecision {
  outcome: 'allowed' | 'refused'
  reason: PinReason | null
  compared: Compared
  /** `quiver-sanitize:<digits>` when the described revision is usable. */
  familyRevision: string | null
  digest: string | null
}

export function familyRevision(revision: string | null): string | null {
  if (revision === null || !REVISION_DIGITS.test(revision)) return null
  return `${RUN_FAMILY}:${revision}`
}

/** Last path segment's tag, when the reference is tag-pinned rather than a digest. */
export function imageTag(image: string): string | null {
  const segment = image.slice(image.lastIndexOf('/') + 1)
  const at = segment.lastIndexOf('@')
  if (at !== -1) return null
  const colon = segment.lastIndexOf(':')
  if (colon === -1) return null
  return segment.slice(colon + 1)
}

export function digestFromImage(image: string | null): string | null {
  if (image === null) return null
  const segment = image.slice(image.lastIndexOf('/') + 1)
  const marker = `${SANITIZE_REPOSITORY}@`
  if (!segment.startsWith(marker)) return null
  const digest = segment.slice(marker.length)
  return DIGEST.test(digest) ? digest : null
}

function refuse(
  reason: PinReason,
  fields: Omit<Parameters<typeof comparedOf>[0], 'reason'>,
  family: string | null,
  digest: string | null,
): PinDecision {
  return {
    outcome: 'refused',
    reason,
    compared: comparedOf({ ...fields, reason }),
    familyRevision: family,
    digest,
  }
}

const IMAGE_ID = /^sha256:[0-9a-f]{64}$/

/** Readable metadata that is not the described pin. Unreadable metadata is separate. */
function taskDiffers(input: EvaluatePinInput): boolean {
  const task = input.task
  if (task === undefined) return false
  if (task.family !== RUN_FAMILY) return true
  if (task.revision === null || task.revision !== input.describedRevision) return true
  if (task.image === null || task.image !== input.describedImage) return true
  return false
}

function taskUnreadable(input: EvaluatePinInput): boolean {
  const task = input.task
  if (task === undefined) return false
  if (task.family === null || task.revision === null || task.image === null) return true
  if (task.imageId === null || !IMAGE_ID.test(task.imageId)) return true
  if (!REVISION_DIGITS.test(task.revision)) return true
  return false
}

/**
 * Pure pin decision. No AWS. The bootstrap tag and the 64-zero sentinel are
 * `pin_missing` before any tag comparison. A task image that is not the
 * described pin is `image_not_pinned` before the tag check.
 */
export function evaluatePin(input: EvaluatePinInput): PinDecision {
  const family = familyRevision(input.describedRevision)
  const digest = digestFromImage(input.describedImage)
  const parsed = parseDeployedRelease(input.parameterText)
  const deployedCommit = parsed?.commit ?? null
  const deployedTag = parsed?.tag ?? null
  const pinnedCommit =
    input.imageTags?.find((tag) => tag.startsWith('pinned-'))?.slice('pinned-'.length) ?? null
  const releaseTag = input.imageTags?.find((tag) => tag.startsWith('v')) ?? null
  const fields = {
    pinnedCommit,
    releaseTag,
    digest,
    deployedCommit,
    deployedTag,
    family: family === null ? null : RUN_FAMILY,
    revision: input.describedRevision,
    waitMs: input.waitMs ?? 0,
  }

  const early = earlyImageReason(input.describedImage)
  const taskEarly = input.task === undefined ? null : earlyImageReason(input.task.image)
  if (taskUnreadable(input)) return refuse('pin_unresolved', fields, family, digest)
  if (taskDiffers(input) && early === null && taskEarly === null) {
    return refuse('image_not_pinned', fields, family, digest)
  }
  if (taskEarly !== null) return refuse(taskEarly, fields, family, digest)
  if (early !== null) return refuse(early, fields, family, digest)
  if (family === null || digest === null) return refuse('pin_unresolved', fields, family, digest)
  if (parsed === null) return refuse('deployed_unreadable', fields, family, digest)
  if (parsed.state === 'deploying') return refuse('api_deploying', fields, family, digest)
  if (input.imageLookup === 'missing' || input.imageLookup === 'skipped') {
    return refuse('pin_missing', fields, family, digest)
  }
  const wantPinned = `pinned-${parsed.commit}`
  const tags = input.imageTags ?? []
  if (!tags.includes(wantPinned) || !tags.includes(parsed.tag)) {
    return refuse('pin_behind_api', fields, family, digest)
  }
  return {
    outcome: 'allowed',
    reason: null,
    compared: comparedOf({ ...fields, reason: null }),
    familyRevision: family,
    digest,
  }
}

/** `pin_missing` for bootstrap and the sentinel. `pin_unresolved` for any other tag. */
export function earlyImageReason(image: string | null): 'pin_missing' | 'pin_unresolved' | null {
  if (image === null || image === '') return 'pin_unresolved'
  const digest = digestFromImage(image)
  if (digest === SENTINEL_DIGEST) return 'pin_missing'
  if (digest !== null) return null
  const tag = imageTag(image)
  if (tag === BOOTSTRAP_TAG) return 'pin_missing'
  if (tag !== null) return 'pin_unresolved'
  return 'pin_unresolved'
}

/** Empty uses the constant. Any other value is `pin_unresolved`. */
export function assertConstant(value: string | undefined, constant: string): void {
  if (value === undefined || value === '' || value === constant) return
  throw new Error('pin_unresolved')
}
