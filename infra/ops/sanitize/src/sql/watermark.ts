import { requireClassB } from '../badValues/classB.js'
import { logInfo } from '../log.js'
import { queryRows, type SqlConn } from '../schema-coverage/liveSchema.js'

export const WATERMARK_SQL = `CREATE TABLE IF NOT EXISTS \`_sanitize_clone_watermark\` (
  \`run_id\` VARCHAR(64) NOT NULL,
  \`source_cluster\` VARCHAR(128) NOT NULL,
  \`created_at\` DATETIME(6) NOT NULL,
  PRIMARY KEY (\`run_id\`)
)`

export async function createWatermark(
  conn: SqlConn,
  runId: string,
  sourceCluster: string,
  createdAt: Date,
): Promise<void> {
  logInfo('create watermark')
  await conn.query(WATERMARK_SQL)
  await conn.query(
    'INSERT INTO `_sanitize_clone_watermark` (`run_id`, `source_cluster`, `created_at`) VALUES (?, ?, ?)',
    [runId, sourceCluster, createdAt],
  )
}

export async function assertWatermark(conn: SqlConn, runId: string): Promise<void> {
  const rows = await queryRows(
    conn,
    'SELECT `run_id` FROM `_sanitize_clone_watermark` WHERE `run_id` = ? LIMIT 1',
    [runId],
  )
  if (rows.length === 0) {
    requireClassB('watermark')
    throw new Error(`watermark missing for run ${runId}`)
  }
}
