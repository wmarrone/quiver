#!/usr/bin/env npx tsx
/**
 * Local dev: remove noah-kb:* measure rows that duplicate an existing Suno measure
 * (same patient, type_code, projected data hash).
 *
 * Usage:
 *   npx tsx scripts/cdr/cleanup-kb-measure-duplicates.ts --org-id 8
 *   npx tsx scripts/cdr/cleanup-kb-measure-duplicates.ts --org-id 8 --apply
 */
import { config } from 'dotenv'
import { createHash } from 'node:crypto'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'
import { canonicalizeJson } from '../../apps/api/src/cdr/adapters/suno/sunoPatientHashRecipe'

config({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../../apps/api/.env') })

type MeasureRow = {
  id: string
  slug: string
  patient_id: number
  type_code: string
  ehr_id: string
  observed_at: Date
  data: Record<string, unknown>
}

function hashMeasureData(data: Record<string, unknown>): string {
  const body = canonicalizeJson(data)
  return createHash('sha256').update(JSON.stringify(body)).digest('hex')
}

function parseArgs(argv: string[]): { orgId: number | null; apply: boolean } {
  let orgId: number | null = null
  let apply = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--apply') {
      apply = true
    } else if (arg === '--org-id' && argv[i + 1] != null) {
      orgId = parseInt(argv[i + 1]!, 10)
      i++
    } else if (arg?.startsWith('--org-id=')) {
      orgId = parseInt(arg.slice('--org-id='.length), 10)
    }
  }
  return { orgId, apply }
}

async function main(): Promise<void> {
  const { orgId, apply } = parseArgs(process.argv.slice(2))
  if (orgId == null || !Number.isFinite(orgId)) {
    console.error(
      'Usage: npx tsx scripts/cdr/cleanup-kb-measure-duplicates.ts --org-id <n> [--apply]',
    )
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
    const [kbRows] = await connection.query<MeasureRow[]>(
      `
        SELECT id, slug, patient_id, type_code, ehr_id, observed_at, data
        FROM cdr_patient_measure
        WHERE org_id = ?
          AND deactivated_at IS NULL
          AND ehr_id LIKE 'noah-kb:%'
      `,
      [orgId],
    )

    const [canonicalRows] = await connection.query<MeasureRow[]>(
      `
        SELECT id, slug, patient_id, type_code, ehr_id, observed_at, data
        FROM cdr_patient_measure
        WHERE org_id = ?
          AND deactivated_at IS NULL
          AND ehr_id NOT LIKE 'noah-kb:%'
      `,
      [orgId],
    )

    const canonicalByKey = new Map<string, MeasureRow[]>()
    for (const row of canonicalRows) {
      const data =
        typeof row.data === 'string' ? (JSON.parse(row.data) as Record<string, unknown>) : row.data
      const key = `${row.patient_id}\0${row.type_code}\0${hashMeasureData(data)}`
      const list = canonicalByKey.get(key) ?? []
      list.push({ ...row, data })
      canonicalByKey.set(key, list)
    }

    const toDelete: Array<{ kb: MeasureRow; keep: MeasureRow }> = []
    for (const kb of kbRows) {
      const data =
        typeof kb.data === 'string' ? (JSON.parse(kb.data) as Record<string, unknown>) : kb.data
      const key = `${kb.patient_id}\0${kb.type_code}\0${hashMeasureData(data)}`
      const matches = canonicalByKey.get(key)
      if (matches == null || matches.length === 0) continue
      toDelete.push({ kb: { ...kb, data }, keep: matches[0]! })
    }

    console.log(`org_id=${orgId} mode=${apply ? 'apply' : 'dry-run'}`)
    console.log(`KB measures scanned: ${kbRows.length}`)
    console.log(`Duplicate noah-kb rows to remove: ${toDelete.length}`)

    for (const { kb, keep } of toDelete.slice(0, 20)) {
      console.log(
        `  delete slug=${kb.slug} ehr_id=${kb.ehr_id} observed_at=${kb.observed_at.toISOString()} ` +
          `keep ehr_id=${keep.ehr_id}`,
      )
    }
    if (toDelete.length > 20) {
      console.log(`  ... and ${toDelete.length - 20} more`)
    }

    if (apply) {
      if (toDelete.length === 0) {
        console.error('No duplicate rows matched; refusing to apply.')
        process.exit(1)
      }
      const ids = toDelete.map(({ kb }) => kb.id)
      const placeholders = ids.map(() => '?').join(', ')
      const [result] = await connection.query(
        `DELETE FROM cdr_patient_measure WHERE id IN (${placeholders})`,
        ids,
      )
      console.log('Deleted rows:', (result as { affectedRows?: number }).affectedRows ?? ids.length)
    } else if (toDelete.length > 0) {
      console.log('Re-run with --apply to delete these rows.')
    }
  } finally {
    await connection.end()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
