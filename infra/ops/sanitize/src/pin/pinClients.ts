import {
  earlyImageReason,
  evaluatePin,
  type EvaluatePinInput,
  type PinDecision,
  type TaskPinView,
} from './pinCheck.js'
import { comparedOf, type PinReason } from './reasons.js'
import {
  DEPLOYED_RELEASE_PARAMETER,
  PIN_CALL_TIMEOUT_MS,
  PIN_PASS_DEADLINE_MS,
  PIN_RETRY_LIMIT,
  RUN_FAMILY,
  SANITIZE_REPOSITORY,
} from './targets.js'

export interface PinAws {
  describeTaskDefinition(family: string): Promise<{ revision: string; image: string } | null>
  getParameter(name: string): Promise<string | null>
  /** Null when the image does not exist. */
  describeImages(repository: string, digest: string): Promise<readonly string[] | null>
}

export interface PinClock {
  now: () => number
  sleep: (ms: number) => Promise<void>
}

export const realClock: PinClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}

export class PinLookupError extends Error {
  readonly reason: PinReason = 'lookup_failed'
  readonly compared
  constructor() {
    super('lookup_failed')
    this.name = 'PinLookupError'
    this.compared = comparedOf({ reason: 'lookup_failed' })
  }
}

function errorName(error: unknown): string {
  if (error instanceof Error) return error.name
  return ''
}

/** Access-denied and validation errors are not retried. */
export function isTerminalAwsError(error: unknown): boolean {
  const name = errorName(error)
  return (
    name === 'AccessDeniedException' ||
    name === 'AccessDenied' ||
    name === 'UnrecognizedClientException' ||
    name === 'InvalidSignatureException' ||
    name === 'ValidationException'
  )
}

export function isImageMissing(error: unknown): boolean {
  const name = errorName(error)
  return name === 'ImageNotFoundException' || name === 'RepositoryNotFoundException'
}

async function callWithTimeout<T>(fn: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error('timeout')
      error.name = 'TimeoutError'
      reject(error)
    }, PIN_CALL_TIMEOUT_MS)
  })
  try {
    return await Promise.race([fn(), timeout])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

async function withRetry<T>(fn: () => Promise<T>, clock: PinClock, deadline: number): Promise<T> {
  let last: unknown
  for (let attempt = 1; attempt <= PIN_RETRY_LIMIT; attempt += 1) {
    if (clock.now() > deadline) throw new PinLookupError()
    try {
      return await callWithTimeout(fn)
    } catch (error) {
      if (isTerminalAwsError(error) || isImageMissing(error)) throw error
      last = error
      if (attempt === PIN_RETRY_LIMIT) break
      await clock.sleep(100 * 2 ** (attempt - 1))
    }
  }
  void last
  throw new PinLookupError()
}

export interface ReadPinResult {
  input: EvaluatePinInput
  decision: PinDecision
  /** True when DescribeImages was not called. */
  skippedImageLookup: boolean
}

/**
 * Reads the latest revision, the parameter, and image tags. Bootstrap and the
 * 64-zero sentinel return before DescribeImages.
 */
export async function readPin(
  aws: PinAws,
  clock: PinClock = realClock,
  task?: TaskPinView,
): Promise<ReadPinResult> {
  const deadline = clock.now() + PIN_PASS_DEADLINE_MS
  let described: { revision: string; image: string } | null
  let parameterText: string | null
  try {
    described = await withRetry(() => aws.describeTaskDefinition(RUN_FAMILY), clock, deadline)
    parameterText = await withRetry(
      () => aws.getParameter(DEPLOYED_RELEASE_PARAMETER),
      clock,
      deadline,
    )
  } catch (error) {
    if (error instanceof PinLookupError) throw error
    if (isImageMissing(error)) throw new PinLookupError()
    if (isTerminalAwsError(error)) throw new PinLookupError()
    throw new PinLookupError()
  }

  const image = described?.image ?? null
  const early = earlyImageReason(image)
  const taskEarly = task === undefined ? null : earlyImageReason(task.image)
  const skipLookup = early !== null || taskEarly !== null
  let imageTags: readonly string[] | null = null
  let imageLookup: EvaluatePinInput['imageLookup'] = 'skipped'
  if (!skipLookup && image !== null) {
    const digest = image.slice(image.lastIndexOf('@') + 1)
    try {
      imageTags = await withRetry(
        () => aws.describeImages(SANITIZE_REPOSITORY, digest),
        clock,
        deadline,
      )
      imageLookup = imageTags === null ? 'missing' : 'found'
    } catch (error) {
      if (isImageMissing(error)) {
        imageTags = null
        imageLookup = 'missing'
      } else if (error instanceof PinLookupError || isTerminalAwsError(error)) {
        throw new PinLookupError()
      } else {
        throw new PinLookupError()
      }
    }
  }

  const input: EvaluatePinInput = {
    describedRevision: described?.revision ?? null,
    describedImage: image,
    parameterText,
    imageTags,
    imageLookup: skipLookup ? 'skipped' : imageLookup,
    ...(task === undefined ? {} : { task }),
  }
  return { input, decision: evaluatePin(input), skippedImageLookup: skipLookup }
}
