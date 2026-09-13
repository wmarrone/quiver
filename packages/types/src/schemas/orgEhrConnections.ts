import { z } from 'zod'

/**
 * Ceiling for an EHR API bearer token.
 *
 * Measured 2026-08-22 from live Secrets Manager entries (length only, no
 * plaintext logged): Suno tokens in test and prod are 42 characters / 42 bytes.
 * Cap at 512 (~12×) so a longer opaque token still fits, while staying well
 * under the `EncryptedFieldService` 3072-byte plaintext guard. Oversized values
 * are rejected at the edge with a 400 rather than failing inside KMS.
 */
export const BEARER_TOKEN_MAX_LENGTH = 512

/**
 * UTF-8 byte ceiling. Kept equal to the character cap so a multibyte string that
 * still fits the character limit cannot sail past Zod and fail inside KMS
 * (`EncryptedFieldService.MAX_PLAINTEXT_BYTES` is the hard backstop at 3072).
 */
export const BEARER_TOKEN_MAX_BYTES = 512

const utf8ByteLength = (value: string): number => new TextEncoder().encode(value).length

export const putBearerTokenSchema = z
  .object({
    bearerToken: z
      .string()
      .min(16, 'Bearer token must be at least 16 characters')
      .max(
        BEARER_TOKEN_MAX_LENGTH,
        `Bearer token must be at most ${BEARER_TOKEN_MAX_LENGTH} characters`,
      )
      .refine((v) => utf8ByteLength(v) <= BEARER_TOKEN_MAX_BYTES, {
        message: `Bearer token must be at most ${BEARER_TOKEN_MAX_BYTES} UTF-8 bytes`,
      }),
  })
  .strict()

export type PutBearerTokenRequest = z.infer<typeof putBearerTokenSchema>

export const AUTO_SYNC_INTERVAL_MIN_MINUTES = 15
export const AUTO_SYNC_INTERVAL_MAX_MINUTES = 10080

export const patchAutoSyncSchema = z
  .object({
    enabled: z.boolean(),
    intervalMinutes: z
      .number()
      .int()
      .min(AUTO_SYNC_INTERVAL_MIN_MINUTES)
      .max(AUTO_SYNC_INTERVAL_MAX_MINUTES)
      .nullable()
      .optional(),
  })
  .strict()

export type PatchAutoSyncRequest = z.infer<typeof patchAutoSyncSchema>

export const patchPendingFullResyncSchema = z
  .object({
    pendingFullResync: z.boolean(),
  })
  .strict()

export type PatchPendingFullResyncRequest = z.infer<typeof patchPendingFullResyncSchema>

export const patchPendingFileImportSchema = z
  .object({
    pendingFileImport: z.boolean(),
  })
  .strict()

export type PatchPendingFileImportRequest = z.infer<typeof patchPendingFileImportSchema>
