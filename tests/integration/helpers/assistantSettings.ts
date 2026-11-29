import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { PlatformSetting } from '../../../apps/api/src/entities/PlatformSetting'
import { assistantSettingsLockName } from '../workerDatabase'

const ASSISTANT_SETTING_KEYS = [
  'platform.assistant_mcp',
  'platform.assistant_mcp_write',
  'platform.assistant_mcp_operator',
  'platform.assistant_mcp_write_per_minute',
  'platform.assistant_mcp_write_per_day',
  'platform.assistant_mcp_deactivate_per_hour',
  'platform.assistant_mcp_user_per_minute',
  'platform.assistant_mcp_ip_per_minute',
] as const

export type AssistantSettingKey = (typeof ASSISTANT_SETTING_KEYS)[number]

const ASSISTANT_SETTING_ENV = [
  'PLATFORM_ASSISTANT_MCP',
  'PLATFORM_ASSISTANT_MCP_WRITE',
  'PLATFORM_ASSISTANT_MCP_OPERATOR',
  'PLATFORM_ASSISTANT_MCP_WRITE_PER_MINUTE',
  'PLATFORM_ASSISTANT_MCP_WRITE_PER_DAY',
  'PLATFORM_ASSISTANT_MCP_DEACTIVATE_PER_HOUR',
  'PLATFORM_ASSISTANT_MCP_USER_PER_MINUTE',
  'PLATFORM_ASSISTANT_MCP_IP_PER_MINUTE',
] as const

const LOCK_WAIT_SECONDS = 900

/** Long enough for `beforeAll` to wait out every other holder in the run. */
export const ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS = (LOCK_WAIT_SECONDS + 60) * 1000

export type AssistantSettingsHold = {
  release: () => Promise<void>
}

/**
 * Integration files run in parallel against one database, and these settings
 * are global rows. A file that reads or changes them holds this MySQL named
 * lock from `beforeAll` to `afterAll`, so those files run one at a time.
 * The hold starts from catalog defaults with no env overrides. `release`
 * puts back the rows and env values that were there before.
 */
export async function holdAssistantSettings(): Promise<AssistantSettingsHold> {
  const lockName = assistantSettingsLockName(process.env.DB_NAME)
  const runner = AppDataSource.createQueryRunner()
  await runner.connect()
  const rows = (await runner.query('SELECT GET_LOCK(?, ?) AS got', [
    lockName,
    LOCK_WAIT_SECONDS,
  ])) as Array<{ got: number | string | null }>
  if (Number(rows[0]?.got) !== 1) {
    await runner.release()
    throw new Error(`could not take ${lockName} within ${LOCK_WAIT_SECONDS}s`)
  }
  const repo = AppDataSource.getRepository(PlatformSetting)
  const keys = [...ASSISTANT_SETTING_KEYS]
  const clear = () =>
    AppDataSource.query(
      `DELETE FROM \`platform_setting\` WHERE \`setting_key\` IN (${keys.map(() => '?').join(', ')})`,
      keys,
    )
  const savedRows = await repo.find({ where: keys.map((settingKey) => ({ settingKey })) })
  const savedEnv = ASSISTANT_SETTING_ENV.map((name) => [name, process.env[name]] as const)
  for (const name of ASSISTANT_SETTING_ENV) delete process.env[name]
  await clear()
  return {
    async release() {
      try {
        await clear()
        if (savedRows.length > 0) await repo.save(savedRows)
        for (const [name, value] of savedEnv) {
          if (value === undefined) delete process.env[name]
          else process.env[name] = value
        }
      } finally {
        await runner.query('SELECT RELEASE_LOCK(?)', [lockName])
        await runner.release()
      }
    },
  }
}

/** Stores one assistant setting. `null` removes the row, so the catalog default applies. */
export async function setAssistantSetting(
  settingKey: AssistantSettingKey,
  value: boolean | number | null,
): Promise<void> {
  const repo = AppDataSource.getRepository(PlatformSetting)
  if (value === null) {
    await repo.delete({ settingKey })
    return
  }
  await repo.upsert({ settingKey, valueJson: value }, ['settingKey'])
}
