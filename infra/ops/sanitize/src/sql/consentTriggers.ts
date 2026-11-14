import {
  CONSENT_APPEND_ONLY_TABLES,
  consentDeleteTriggerName,
  consentDeleteTriggerSql,
  consentUpdateTriggerName,
  consentUpdateTriggerSql,
} from '@quiver/types/consent-append-only'
import { logInfo } from '../log.js'
import { quoteIdent, type SqlConn } from '../schema-coverage/liveSchema.js'
import { assertWatermark } from './watermark.js'

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'consent edit failed'
}

async function dropConsentTriggers(conn: SqlConn): Promise<void> {
  for (const table of CONSENT_APPEND_ONLY_TABLES) {
    await conn.query(`DROP TRIGGER IF EXISTS ${quoteIdent(consentUpdateTriggerName(table))}`)
    await conn.query(`DROP TRIGGER IF EXISTS ${quoteIdent(consentDeleteTriggerName(table))}`)
  }
  logInfo('drop consent triggers', { dropped: CONSENT_APPEND_ONLY_TABLES.length * 2 })
}

async function recreateConsentTriggers(conn: SqlConn): Promise<void> {
  for (const table of CONSENT_APPEND_ONLY_TABLES) {
    await conn.query(consentUpdateTriggerSql(table))
    await conn.query(consentDeleteTriggerSql(table))
  }
  logInfo('restore consent triggers', { restored: CONSENT_APPEND_ONLY_TABLES.length * 2 })
}

/**
 * Drop the five append-only consent triggers, run the edit, then recreate the
 * same trigger bodies. A failure in that window fails the caller. Recreate
 * still runs after a failed edit so the clone is locked again. If recreate
 * fails, this throws and the caller must not produce a pack.
 */
export async function editAppendOnlyConsent(
  conn: SqlConn,
  runId: string,
  edit: () => Promise<void>,
): Promise<void> {
  await assertWatermark(conn, runId)
  await dropConsentTriggers(conn)
  let editError: unknown
  try {
    await edit()
  } catch (error) {
    editError = error
  }
  try {
    await recreateConsentTriggers(conn)
  } catch (error) {
    if (editError === undefined) throw error
    throw new Error(`consent triggers were not restored: ${errorText(error)}`, { cause: editError })
  }
  if (editError !== undefined) throw editError
}
