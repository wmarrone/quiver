import { describe, expect, it } from 'vitest'
import {
  AUTO_SYNC_INTERVAL_MIN_MINUTES,
  BEARER_TOKEN_MAX_BYTES,
  BEARER_TOKEN_MAX_LENGTH,
  patchAutoSyncSchema,
  putBearerTokenSchema,
} from '../schemas/orgEhrConnections'

describe('patchAutoSyncSchema', () => {
  it('requires a JSON boolean for enabled (rejects MySQL 0/1 and a missing field)', () => {
    expect(patchAutoSyncSchema.parse({ enabled: true }).enabled).toBe(true)
    expect(patchAutoSyncSchema.safeParse({ enabled: 1 }).success).toBe(false)
    expect(patchAutoSyncSchema.safeParse({ enabled: 0 }).success).toBe(false)
    expect(patchAutoSyncSchema.safeParse({}).success).toBe(false)
  })

  it('rejects an interval below the 30-minute Scheduler tick floor', () => {
    expect(AUTO_SYNC_INTERVAL_MIN_MINUTES).toBe(30)
    expect(
      patchAutoSyncSchema.safeParse({ enabled: true, intervalMinutes: 15 }).success,
    ).toBe(false)
    expect(
      patchAutoSyncSchema.parse({ enabled: true, intervalMinutes: 30 }).intervalMinutes,
    ).toBe(30)
  })
})

describe('putBearerTokenSchema', () => {
  it('accepts a token at the maximum character length', () => {
    const token = 'a'.repeat(BEARER_TOKEN_MAX_LENGTH)
    expect(putBearerTokenSchema.parse({ bearerToken: token }).bearerToken).toBe(token)
  })

  it('rejects a token one character over the cap', () => {
    // The cap exists so an oversized token fails at the edge with a 400 instead
    // of inside KMS, where the plaintext limit would surface as a 502.
    const result = putBearerTokenSchema.safeParse({
      bearerToken: 'a'.repeat(BEARER_TOKEN_MAX_LENGTH + 1),
    })
    expect(result.success).toBe(false)
  })

  it('rejects a multibyte token under the character cap but over the byte cap', () => {
    // Each 'あ' is 3 UTF-8 bytes. 200 chars → 600 bytes: under BEARER_TOKEN_MAX_LENGTH
    // (512) but over BEARER_TOKEN_MAX_BYTES (512). The character-only gate would miss this.
    const token = 'あ'.repeat(200)
    expect(token.length).toBeLessThanOrEqual(BEARER_TOKEN_MAX_LENGTH)
    expect(new TextEncoder().encode(token).length).toBeGreaterThan(BEARER_TOKEN_MAX_BYTES)
    expect(putBearerTokenSchema.safeParse({ bearerToken: token }).success).toBe(false)
  })

  it('rejects a token below the minimum length', () => {
    expect(putBearerTokenSchema.safeParse({ bearerToken: 'short' }).success).toBe(false)
  })

  it('rejects unknown keys so a secret cannot ride along', () => {
    const result = putBearerTokenSchema.safeParse({
      bearerToken: 'a'.repeat(32),
      bearerTokenSecretArn: 'arn:aws:secretsmanager:us-east-2:1:secret:x',
    })
    expect(result.success).toBe(false)
  })
})
