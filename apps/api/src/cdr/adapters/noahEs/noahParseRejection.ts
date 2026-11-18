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
  captureId: string,
  rejections: readonly LoggedNoahParseRejection[],
): void {
  for (const rejection of rejections) {
    console.error('[noah-es] parse_rejected', {
      orgId,
      captureId,
      reason: rejection.reason,
      byteSize: rejection.byteSize,
      payloadSha256: rejection.payloadSha256,
    })
  }
}
