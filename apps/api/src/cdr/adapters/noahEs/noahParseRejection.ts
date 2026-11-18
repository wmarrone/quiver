import { createHash } from 'node:crypto'
import type { NoahParseRejection, NoahParseRejectionReason } from '@quiver/types'

/** In-memory rejection. The hash is for the log line and is not stored. */
export type LoggedNoahParseRejection = NoahParseRejection & { payloadSha256: string }

export function loggedParseRejection(
  reason: NoahParseRejectionReason,
  byteSize: number,
  payload: string,
): LoggedNoahParseRejection {
  return {
    status: 'parse_rejected',
    reason,
    byteSize,
    payloadSha256: createHash('sha256').update(payload).digest('hex'),
  }
}

export function storedParseRejection(rejection: NoahParseRejection): NoahParseRejection {
  return { status: 'parse_rejected', reason: rejection.reason, byteSize: rejection.byteSize }
}

export function logParseRejections(
  orgId: number,
  captureSlug: string,
  rejections: readonly LoggedNoahParseRejection[],
): void {
  for (const rejection of rejections) {
    console.error('[noah-es] parse_rejected', {
      orgId,
      captureSlug,
      reason: rejection.reason,
      byteSize: rejection.byteSize,
      payloadSha256: rejection.payloadSha256,
    })
  }
}

/** Count and log only the first time this payload hash commits. */
export function noteCommittedRejections(input: {
  wasNew: boolean
  orgId: number
  captureSlug: string
  rejections: readonly LoggedNoahParseRejection[]
  counts?: { parseRejected: Record<NoahParseRejectionReason, number> }
}): void {
  if (!input.wasNew || input.rejections.length === 0) return
  if (input.counts != null) {
    for (const rejection of input.rejections) {
      input.counts.parseRejected[rejection.reason] += 1
    }
  }
  logParseRejections(input.orgId, input.captureSlug, input.rejections)
}
