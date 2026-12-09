import { z } from 'zod'
import { bullseyeDefaultChartSchema } from '../bullseye/defaultChart.js'
import { PLATFORM_SETTING_KEYS } from '../platformSettingsCatalog.js'
import {
  AUTO_SYNC_INTERVAL_MAX_MINUTES,
  AUTO_SYNC_INTERVAL_MIN_MINUTES,
} from './orgEhrConnections.js'

/** GET only — leftover stored values written before the 30-minute Scheduler-tick floor. */
const AUTO_SYNC_INTERVAL_READ_MIN_MINUTES = 15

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

function sunoSettingsSchemaAtIntervalMin(intervalMin: number, defaultVisitWindowRefresh: boolean) {
  return z
    .object({
      apiBaseUrl: httpsUrlSchema,
      appBaseUrl: httpsUrlSchema,
      pageDelayMs: z.number().int().min(0),
      maxRetries: z.number().int().positive(),
      rateLimitMaxRetries: z.number().int().positive(),
      autoSyncIntervalMinutes: z
        .number()
        .int()
        .min(intervalMin)
        .max(AUTO_SYNC_INTERVAL_MAX_MINUTES),
      scheduledHarvestMaxConcurrent: z.number().int().min(1).max(16),
      scheduledHarvestMaxConcurrentHeavy: z.number().int().min(1).max(16),
      fileFeedMissingTypeGraceHours: z.number().int().min(1).max(72),
      visitWindowRefreshEnabled: defaultVisitWindowRefresh
        ? z.boolean().default(true)
        : z.boolean(),
    })
    .strict()
    .refine((s) => s.scheduledHarvestMaxConcurrentHeavy <= s.scheduledHarvestMaxConcurrent, {
      message: 'Heavy concurrency must be at most scheduled harvest concurrency',
      path: ['scheduledHarvestMaxConcurrentHeavy'],
    })
}

const workQueueSettingsSchema = z
  .object({
    maxConcurrentHeavy: z.number().int().min(1).max(16),
  })
  .strict()

const noahEsSettingsSchema = z
  .object({
    maxConcurrentEventDrains: z.number().int().min(1).max(16),
    eventCatchUpOrgBatch: z.number().int().min(1).max(32),
    maxConcurrentCollapses: z.number().int().min(1).max(4),
    eventBurstCollapseThreshold: z.number().int().min(1).max(10000),
    eventDrainClaimBatch: z.number().int().min(1).max(200),
    webhookMaxPerConnectionHour: z.number().int().min(1).max(100000),
    eventBacklogAlarmSeconds: z.number().int().min(60).max(86400),
    subscriptionCheckIntervalMinutes: z.number().int().min(15).max(1440),
  })
  .strict()

const sunoSettingsWriteSchema = sunoSettingsSchemaAtIntervalMin(
  AUTO_SYNC_INTERVAL_MIN_MINUTES,
  false,
)
const sunoSettingsReadSchema = sunoSettingsSchemaAtIntervalMin(
  AUTO_SYNC_INTERVAL_READ_MIN_MINUTES,
  true,
)

const bullseyeSettingsSchema = z
  .object({
    defaultChart: bullseyeDefaultChartSchema,
  })
  .strict()

const platformSettingsGroupSchema = z
  .object({
    assistantMcp: z.boolean(),
    assistantMcpWrite: z.boolean(),
    assistantMcpOperator: z.boolean(),
    assistantMcpWritePerMinute: z.number().int().min(0),
    assistantMcpWritePerDay: z.number().int().min(0),
    assistantMcpDeactivatePerHour: z.number().int().min(0),
    assistantMcpUserPerMinute: z.number().int().min(0),
    assistantMcpIpPerMinute: z.number().int().min(0),
    documentsReaperEnabled: z.boolean(),
    patientIntakeViewEnabled: z.boolean(),
    careVisitWorkspace: z.boolean(),
  })
  .strict()

const platformSettingsReadGroupSchema = platformSettingsGroupSchema
  .extend({
    patientIntakeViewEnabled: z.boolean().default(false),
    careVisitWorkspace: z.boolean().default(false),
  })
  .strict()

const putPlatformSettingsGroupSchema = platformSettingsGroupSchema
  .extend({
    careVisitWorkspace: z.boolean().optional(),
    patientIntakeViewEnabled: z.boolean().optional(),
  })
  .strict()

/** PUT body — full matrix replace. Every group, including `platform`, is required. */
export const putPlatformSettingsRequestSchema = z
  .object({
    suno: sunoSettingsWriteSchema,
    workQueue: workQueueSettingsSchema,
    noahEs: noahEsSettingsSchema,
    bullseye: bullseyeSettingsSchema,
    platform: putPlatformSettingsGroupSchema,
  })
  .strict()

const platformSettingKeySchema = z.enum(PLATFORM_SETTING_KEYS as unknown as [string, ...string[]])

const settingSourceValueSchema = z.enum(['env', 'database', 'default'])

const sourcesSchema = z.preprocess(
  (input) => {
    if (input != null && typeof input === 'object' && !Array.isArray(input)) {
      const record = input as Record<string, unknown>
      let patched: Record<string, unknown> | null = null
      for (const key of PLATFORM_SETTING_KEYS) {
        if (!(key in record)) {
          patched ??= { ...record }
          patched[key] = 'default'
        }
      }
      return patched ?? input
    }
    return input
  },
  z.record(platformSettingKeySchema, settingSourceValueSchema),
)

const rejectedSourcesSchema = z.partialRecord(
  platformSettingKeySchema,
  z.array(z.enum(['database', 'env'])),
)

/** GET response — effective values, sources, and rejected sources. Not passthrough. */
export const platformSettingsMetaPayloadSchema = z
  .object({
    suno: sunoSettingsReadSchema,
    workQueue: workQueueSettingsSchema,
    noahEs: noahEsSettingsSchema,
    bullseye: bullseyeSettingsSchema,
    platform: platformSettingsReadGroupSchema,
    sources: sourcesSchema,
    rejectedSources: rejectedSourcesSchema,
  })
  .strict()
