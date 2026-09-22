import type { NoahEsAuthorizationRequest } from '../../entities/NoahEsAuthorizationRequest'
import type { NoahEsConnection } from '../../entities/NoahEsConnection'
import { applyNoahEsTransition, tokenDiesUnused } from './applyNoahEsTransition'
import {
  NOAH_ES_PUBLIC_IP_MAX,
  NOAH_ES_PUBLIC_TOKEN_MAX,
  NOAH_ES_PUBLIC_WINDOW_MS,
  type NoahEsOrgRow,
  type NoahEsStore,
} from './noahEsStore'
import { digestsEqual, hmacSha256, tokenMaterial } from './tokenCrypto'

export type NoahEsLookupOk = {
  ok: true
  connection: NoahEsConnection
  request: NoahEsAuthorizationRequest
  practice: NoahEsOrgRow
  tokenHash: Buffer
}

export type NoahEsLookupResult = NoahEsLookupOk | { ok: false }

/**
 * Only public redeem and continue lookup.
 * HMAC of the presented token, or of a fixed-length dummy, always runs before any branch.
 */
export async function lookupApprovalToken(
  deps: {
    pepper: string
    store: NoahEsStore
    now: Date
    ip: string
    /** When set, the continue nonce must match. Omitted on landing GET. */
    nonce?: string
  },
  raw: string,
): Promise<NoahEsLookupResult> {
  const material = tokenMaterial(raw)
  const digest = hmacSha256(deps.pepper, material)
  const ipAllowed = await deps.store.consumeRate(
    `noah-es-pub:ip:${deps.ip}`,
    NOAH_ES_PUBLIC_IP_MAX,
    NOAH_ES_PUBLIC_WINDOW_MS,
  )
  const hashAllowed = await deps.store.consumeRate(
    `noah-es-pub:hash:${digest.toString('hex')}`,
    NOAH_ES_PUBLIC_TOKEN_MAX,
    NOAH_ES_PUBLIC_WINDOW_MS,
  )
  const enabled = await deps.store.isEnabled()
  const request = await deps.store.findRequestByTokenHash(digest)
  const stored = request?.tokenHash ?? Buffer.alloc(32, 1)
  const equal = digestsEqual(digest, stored)
  if (
    !ipAllowed ||
    !hashAllowed ||
    !enabled ||
    !equal ||
    request == null ||
    request.tokenHash == null
  ) {
    return { ok: false }
  }
  const connection = await deps.store.findConnectionById(request.connectionId)
  if (
    connection == null ||
    connection.orgId !== request.orgId ||
    connection.deactivatedAt != null
  ) {
    return { ok: false }
  }
  const practice = await deps.store.findOrgById(connection.orgId)
  if (practice == null) {
    return { ok: false }
  }
  if (
    tokenDiesUnused(request.tokenState) &&
    request.tokenExpiresAt.getTime() <= deps.now.getTime()
  ) {
    applyNoahEsTransition(connection, request, { kind: 'expire', now: deps.now })
    await deps.store.saveRequest(request)
    await deps.store.saveConnection(connection)
    return { ok: false }
  }
  if (deps.nonce !== undefined) {
    const nonceDigest = hmacSha256(deps.pepper, tokenMaterial(deps.nonce))
    const storedNonce = request.continueNonceHash ?? Buffer.alloc(32, 2)
    const nonceOk = digestsEqual(nonceDigest, storedNonce)
    const fresh =
      request.continueNonceExpiresAt != null &&
      request.continueNonceExpiresAt.getTime() > deps.now.getTime()
    if (!nonceOk || !fresh || request.continueNonceHash == null) {
      return { ok: false }
    }
  }
  return { ok: true, connection, request, practice, tokenHash: digest }
}
