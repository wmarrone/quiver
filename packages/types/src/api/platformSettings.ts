import type { BullseyeDefaultChart } from '../bullseye/defaultChart.js'
import type { PlatformSettingKey } from '../platformSettingsCatalog.js'

/** Nested operator-friendly body for platform settings (PUT and nested portion of GET). */
export type PlatformSettingsPayload = {
  suno: {
    apiBaseUrl: string
    appBaseUrl: string
    pageDelayMs: number
    maxRetries: number
    rateLimitMaxRetries: number
    autoSyncIntervalMinutes: number
    scheduledHarvestMaxConcurrent: number
    scheduledHarvestMaxConcurrentHeavy: number
    fileFeedMissingTypeGraceHours: number
    visitWindowRefreshEnabled: boolean
  }
  workQueue: {
    maxConcurrentHeavy: number
  }
  noahEs: {
    maxConcurrentEventDrains: number
    eventCatchUpOrgBatch: number
    maxConcurrentCollapses: number
    eventBurstCollapseThreshold: number
    eventDrainClaimBatch: number
    webhookMaxPerConnectionHour: number
    eventBacklogAlarmSeconds: number
    subscriptionCheckIntervalMinutes: number
  }
  bullseye: {
    defaultChart: BullseyeDefaultChart
  }
  platform: {
    assistantMcp: boolean
    assistantMcpWrite: boolean
    assistantMcpOperator: boolean
    assistantMcpWritePerMinute: number
    assistantMcpWritePerDay: number
    assistantMcpDeactivatePerHour: number
    assistantMcpUserPerMinute: number
    assistantMcpIpPerMinute: number
    documentsReaperEnabled: boolean
    careVisitWorkspace: boolean
    patientIntakeViewEnabled: boolean
  }
}

export type PlatformSettingSource = 'env' | 'database' | 'default'

/** `GET /api/internal/platform-settings` — effective values plus per-key source. */
export type PlatformSettingsMetaPayload = PlatformSettingsPayload & {
  sources: Record<PlatformSettingKey, PlatformSettingSource>
  /** Sources that were present and failed the key schema. Absent key means nothing was rejected. */
  rejectedSources: Partial<Record<PlatformSettingKey, ('database' | 'env')[]>>
}

/**
 * Request body for `PUT /api/internal/platform-settings`.
 * `platform.careVisitWorkspace` and `platform.patientIntakeViewEnabled` are
 * optional on write so older callers that omit them leave their stored DB
 * values unchanged (defaulting to `false` when unset).
 */
export type PutPlatformSettingsRequest = Omit<PlatformSettingsPayload, 'platform'> & {
  platform: Omit<
    PlatformSettingsPayload['platform'],
    'careVisitWorkspace' | 'patientIntakeViewEnabled'
  > & {
    careVisitWorkspace?: boolean
    patientIntakeViewEnabled?: boolean
  }
}
