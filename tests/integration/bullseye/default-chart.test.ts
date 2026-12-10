import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { BULLSEYE_FALLBACK_CHART } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import {
  ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS,
  holdAssistantSettings,
  type AssistantSettingsHold,
} from '../helpers/assistantSettings'
import { createLoggedInPlatformAdminClient } from '../helpers/platformAdminClient'
import { describeDb } from '../setup'

const { exchangeAuthorizationCode } = vi.hoisted(() => ({
  exchangeAuthorizationCode: vi.fn(),
}))

vi.mock('../../../apps/api/src/services/auth/tokenExchange', async (importOriginal) => {
  /* eslint-disable @typescript-eslint/consistent-type-imports -- vitest importOriginal typing */
  const actual =
    await importOriginal<typeof import('../../../apps/api/src/services/auth/tokenExchange')>()
  /* eslint-enable @typescript-eslint/consistent-type-imports */
  return {
    ...actual,
    exchangeAuthorizationCode,
  }
})

describeDb('integration: bullseye default chart', () => {
  let settings: AssistantSettingsHold | undefined

  // The settings PUT below rewrites the assistant rows too.
  beforeAll(async () => {
    settings = await holdAssistantSettings()
  }, ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS)

  afterAll(async () => {
    await settings?.release()
  })

  it('falls back from an invalid row, then round-trips a saved chart', async () => {
    const { client } = await createLoggedInPlatformAdminClient(vi.mocked(exchangeAuthorizationCode))

    await AppDataSource.query(`DELETE FROM platform_setting WHERE setting_key = ?`, [
      'bullseye.defaultChart',
    ])
    await AppDataSource.query(
      `INSERT INTO platform_setting (setting_key, value_json) VALUES (?, CAST(? AS JSON))
       ON DUPLICATE KEY UPDATE value_json = VALUES(value_json)`,
      ['bullseye.defaultChart', JSON.stringify({ rings: 2, breakpoints: [1, 1] })],
    )

    const fallback = await client.bullseye.defaults()
    expect(fallback.chart).toEqual({
      rings: BULLSEYE_FALLBACK_CHART.rings,
      breakpoints: [...BULLSEYE_FALLBACK_CHART.breakpoints],
    })

    const rejected = await client.internalPlatformSettings.get()
    expect(rejected.rejectedSources['bullseye.defaultChart']).toEqual(['database'])
    expect(rejected.bullseye.defaultChart).toEqual(fallback.chart)

    const saved = { rings: 2, breakpoints: [4, 9] }
    await client.internalPlatformSettings.put({
      suno: rejected.suno,
      workQueue: rejected.workQueue,
      noahEs: rejected.noahEs,
      bullseye: { defaultChart: saved },
      platform: {
        assistantMcp: false,
        assistantMcpWrite: false,
        assistantMcpOperator: false,
        assistantMcpWritePerMinute: 300,
        assistantMcpWritePerDay: 0,
        assistantMcpDeactivatePerHour: 60,
        assistantMcpUserPerMinute: 300,
        assistantMcpIpPerMinute: 300,
        documentsReaperEnabled: true,
        patientIntakeViewEnabled: false,
      },
    })
    const again = await client.bullseye.defaults()
    expect(again.chart).toEqual(saved)
  })
})
