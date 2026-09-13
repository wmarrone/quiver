import { z } from 'zod'
import { PLATFORM_SETTING_KEYS } from '../platformSettingsCatalog.js'

const httpsUrlSchema = z
  .string()
  .min(1)
  .refine((u) => {
    try {
      const parsed = new URL(u)
      return parsed.protocol === 'https:'
    } catch {
      return false
    }
  }, 'Must be an HTTPS URL')
  .transform((u) => u.replace(/\/$/, ''))

const sunoSettingsSchema = z
  .object({
    apiBaseUrl: httpsUrlSchema,
    pageDelayMs: z.number().int().min(0),
    maxRetries: z.number().int().positive(),
    rateLimitMaxRetries: z.number().int().positive(),
    autoSyncIntervalMinutes: z.number().int().min(15).max(10080),
    scheduledHarvestMaxConcurrent: z.number().int().min(1).max(16),
    scheduledHarvestMaxConcurrentHeavy: z.number().int().min(1).max(16),
    fileFeedMissingTypeGraceHours: z.number().int().min(1).max(72),
  })
  .strict()
  .refine((s) => s.scheduledHarvestMaxConcurrentHeavy <= s.scheduledHarvestMaxConcurrent, {
    message: 'Heavy concurrency must be at most scheduled harvest concurrency',
    path: ['scheduledHarvestMaxConcurrentHeavy'],
  })

/** PUT body — full matrix replace. */
export const putPlatformSettingsRequestSchema = z
  .object({
    suno: sunoSettingsSchema,
  })
  .strict()

const platformSettingKeySchema = z.enum(
  PLATFORM_SETTING_KEYS as unknown as [string, ...string[]],
)

const sourcesSchema = z.record(platformSettingKeySchema, z.enum(['env', 'database', 'default']))

/** GET response — effective values plus sources. */
export const platformSettingsMetaPayloadSchema = z
  .object({
    suno: sunoSettingsSchema,
    sources: sourcesSchema,
  })
  .strict()
