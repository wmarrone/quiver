#!/usr/bin/env npx tsx
/**
 * List cdr_patient_measure rows that look like a Suno harvest overwrote a
 * KB-uploaded measure on the same ehr_id (content-dedup adopted a Suno UUID,
 * then last-writer-wins thinned the blob).
 *
 * Dry-run only. Prints measure id, ehr_id, and org_id — no patient names.
 *
 * This finds overwrites, not historical "export not richer → skip" rows
 * (those never grew a KB capture on the UUID). A clean run is not "no KB
 * re-import needed." After ranked writes are deployed, practice-wide KB
 * re-import is the restore for both overwrites and skips. Do not re-project
 * from slim captures here — normalized is lossy by design.
 *
 * Usage:
 *   npx tsx scripts/cdr/repair-noah-measure-source-rank.ts --org-id 8
 */
import { config } from 'dotenv'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'

config({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../../apps/api/.env') })

type CandidateRow = {
  id: string
  ehr_id: string
  org_id: number
}

function parseArgs(argv: string[]): { orgId: number | null } {
  let orgId: number | null = null
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--org-id' && argv[i + 1] != null) {
      orgId = parseInt(argv[i + 1]!, 10)
      i++
    } else if (arg?.startsWith('--org-id=')) {
      orgId = parseInt(arg.slice('--org-id='.length), 10)
    }
  }
  return { orgId }
}

async function main(): Promise<void> {
  const { orgId } = parseArgs(process.argv.slice(2))
  if (orgId == null || !Number.isFinite(orgId)) {
    console.error('Usage: npx tsx scripts/cdr/repair-noah-measure-source-rank.ts --org-id <n>')
    process.exit(1)
  }

  const connection = await mysql.createConnection({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: parseInt(process.env.DB_PORT ?? '3306', 10),
    user: process.env.DB_USER ?? '',
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME ?? 'quiver_dev',
    timezone: 'Z',
  })

  try {
    const [rows] = await connection.query<CandidateRow[]>(
      `
        SELECT m.id, m.ehr_id, m.org_id
        FROM cdr_patient_measure m
        INNER JOIN cdr_source_capture current ON current.id = m.source_capture_id
        WHERE m.org_id = ?
          AND m.deactivated_at IS NULL
          AND current.ehr_record_kind = 'patient_measure'
          AND (
            JSON_UNQUOTE(JSON_EXTRACT(current.raw_payload, '$.sourceUsed')) IS NULL
            OR JSON_UNQUOTE(JSON_EXTRACT(current.raw_payload, '$.sourceUsed')) <> 'noah_kb_export'
          )
          AND EXISTS (
            SELECT 1
            FROM cdr_source_capture older
            WHERE older.org_id = current.org_id
              AND older.ehr_record_kind = 'patient_measure'
              AND older.ehr_record_id = current.ehr_record_id
              AND older.id <> current.id
              AND JSON_UNQUOTE(JSON_EXTRACT(older.raw_payload, '$.sourceUsed')) = 'noah_kb_export'
          )
        ORDER BY m.id
      `,
      [orgId],
    )

    console.log(`org_id=${orgId} overwrite_candidates=${rows.length}`)
    for (const row of rows) {
      console.log(`measure_id=${row.id} ehr_id=${row.ehr_id} org_id=${row.org_id}`)
    }
    if (rows.length === 0) {
      console.log(
        'No overwrite candidates. Historical richness-skips are not listed; re-import still covers those.',
      )
    } else {
      console.log('Restore is operator KB re-import after ranked writes are deployed.')
    }
  } finally {
    await connection.end()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
