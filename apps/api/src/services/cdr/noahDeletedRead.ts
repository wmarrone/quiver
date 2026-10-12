import type { DataSource } from 'typeorm'
import { NOAH_ES_EHR_CODE } from './activePatient'

export type NoahDeletedClock = 'noah' | 'received'

export type NoahDeletedRow = {
  kind: 'deleted_patient' | 'deleted_action' | 'merged_alias'
  patientSlug: string
  noahOnly: boolean
  measureSlug: string
  survivorPatientSlug: string | null
  occurredAt: string
  occurredAtSource: NoahDeletedClock
  sourceTable: string
  sourceId: string
}

type RawClock = {
  patientSlug: string | null
  measureSlug: string | null
  survivorPatientSlug: string | null
  noahOnly: number | boolean | null
  occurredAt: Date | string | null
  transmissionAt: Date | string | null
  sourceId: number | string | null
}

function asDate(value: unknown): Date | null {
  if (value == null) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof value !== 'string' || value.trim().length === 0) return null
  const iso = value.includes('T') ? value.trim() : value.trim().replace(' ', 'T')
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`
  const parsed = new Date(zoned)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function clockOf(
  transmissionAt: unknown,
  occurredAt: unknown,
): { occurredAt: string; occurredAtSource: NoahDeletedClock } | null {
  const at = asDate(occurredAt)
  if (at == null) return null
  return {
    occurredAt: at.toISOString(),
    occurredAtSource: asDate(transmissionAt) != null ? 'noah' : 'received',
  }
}

function logMissingActionClock(orgId: number, locatorId: string): void {
  console.error(`[noah-es] deleted action clock missing orgId=${orgId} locatorId=${locatorId}`)
}

const GUID_FALLBACK = `
  LEFT JOIN noah_es_guid_tombstone g
    ON g.id = (
      SELECT g2.id
        FROM noah_es_guid_tombstone g2
       WHERE g2.org_id = l.org_id
         AND g2.patient_id = l.patient_id
         AND g2.kind = 'deleted'
       ORDER BY g2.event_at DESC, g2.id DESC
       LIMIT 1
    )
`

function patientSql(slug: string | null): string {
  const slugClause = slug == null ? '' : ' AND p.slug = ?'
  return `
    SELECT p.slug AS patientSlug,
           p.id AS sourceId,
           '' AS measureSlug,
           (p.ehr_system = ?) AS noahOnly,
           COALESCE(g.transmission_at, g.created_at) AS occurredAt,
           g.transmission_at AS transmissionAt
      FROM cdr_patient p
      JOIN noah_es_guid_tombstone g
        ON g.org_id = p.org_id AND g.patient_id = p.id AND g.kind = 'deleted'
     WHERE p.org_id = ? AND p.noah_deleted_at IS NOT NULL${slugClause}
     ORDER BY occurredAt DESC, patientSlug ASC, sourceId ASC
  `
}

function actionSql(slug: string | null, limited: boolean): string {
  const slugClause = slug == null ? '' : ' AND p.slug = ?'
  const limit = limited ? ' LIMIT ?' : ''
  return `
    SELECT l.id AS sourceId,
           p.slug AS patientSlug,
           COALESCE(m.slug, '') AS measureSlug,
           COALESCE(a.transmission_at, a.created_at, g.transmission_at, g.created_at) AS occurredAt,
           CASE WHEN a.id IS NOT NULL THEN a.transmission_at ELSE g.transmission_at END AS transmissionAt
      FROM noah_es_action_locator l
      JOIN cdr_patient p ON p.id = l.patient_id AND p.org_id = l.org_id
      LEFT JOIN noah_es_action_tombstone a
        ON a.org_id = l.org_id AND a.action_id = l.action_id
      ${GUID_FALLBACK}
      LEFT JOIN cdr_patient_measure m
        ON m.org_id = l.org_id AND m.ehr_id = l.action_id AND m.patient_id = l.patient_id
     WHERE l.org_id = ?
       AND l.removed_at IS NOT NULL
       AND (a.id IS NOT NULL OR g.id IS NOT NULL)${slugClause}
     ORDER BY occurredAt DESC, patientSlug ASC, measureSlug ASC, sourceId ASC${limit}
  `
}

function aliasSql(slug: string | null, limited: boolean): string {
  const slugClause = slug == null ? '' : ' AND p.slug = ?'
  const limit = limited ? ' LIMIT ?' : ''
  return `
    SELECT g.id AS sourceId,
           p.slug AS patientSlug,
           '' AS measureSlug,
           survivor.slug AS survivorPatientSlug,
           g.event_at AS occurredAt,
           g.transmission_at AS transmissionAt
      FROM noah_es_guid_tombstone g
      JOIN cdr_patient p ON p.id = g.patient_id AND p.org_id = g.org_id
      JOIN cdr_patient survivor
        ON survivor.org_id = g.org_id
       AND (
         survivor.id = p.noah_merged_into_patient_id
         OR survivor.noah_patient_guid = g.merged_into_guid
       )
     WHERE g.org_id = ? AND g.kind = 'merged' AND g.patient_id IS NOT NULL${slugClause}
     ORDER BY occurredAt DESC, patientSlug ASC, sourceId ASC${limit}
  `
}

function compareRows(a: NoahDeletedRow, b: NoahDeletedRow): number {
  if (a.occurredAt !== b.occurredAt) return a.occurredAt < b.occurredAt ? 1 : -1
  if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1
  if (a.patientSlug !== b.patientSlug) return a.patientSlug < b.patientSlug ? -1 : 1
  if (a.measureSlug !== b.measureSlug) return a.measureSlug < b.measureSlug ? -1 : 1
  if (a.sourceTable !== b.sourceTable) return a.sourceTable < b.sourceTable ? -1 : 1
  const aId = Number(a.sourceId)
  const bId = Number(b.sourceId)
  if (Number.isFinite(aId) && Number.isFinite(bId) && aId !== bId) return aId - bId
  return a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0
}

function pushClock(
  rows: NoahDeletedRow[],
  kind: NoahDeletedRow['kind'],
  row: RawClock,
  sourceTable: string,
): void {
  const clock = clockOf(row.transmissionAt, row.occurredAt)
  if (clock == null || row.patientSlug == null || row.sourceId == null) return
  if (kind === 'merged_alias' && row.survivorPatientSlug == null) return
  rows.push({
    kind,
    patientSlug: row.patientSlug,
    noahOnly: row.noahOnly === true || row.noahOnly === 1,
    measureSlug: row.measureSlug ?? '',
    survivorPatientSlug: row.survivorPatientSlug,
    sourceTable,
    sourceId: String(row.sourceId),
    ...clock,
  })
}

async function logUnclockedActions(
  dataSource: DataSource,
  orgId: number,
  patientSlug: string | null,
): Promise<void> {
  const slugClause = patientSlug == null ? '' : ' AND p.slug = ?'
  const params: unknown[] = [orgId]
  if (patientSlug != null) params.push(patientSlug)
  const missing = (await dataSource.query(
    `SELECT l.id AS locatorId
       FROM noah_es_action_locator l
       JOIN cdr_patient p ON p.id = l.patient_id AND p.org_id = l.org_id
       LEFT JOIN noah_es_action_tombstone a
         ON a.org_id = l.org_id AND a.action_id = l.action_id
       ${GUID_FALLBACK}
      WHERE l.org_id = ? AND l.removed_at IS NOT NULL
        AND a.id IS NULL AND g.id IS NULL${slugClause}
      LIMIT 32`,
    params,
  )) as Array<{ locatorId: number | string }>
  for (const row of missing) logMissingActionClock(orgId, String(row.locatorId))
}

export async function listNoahDeletedRows(
  dataSource: DataSource,
  input: { orgId: number; offset: number; limit: number; patientSlug?: string | null },
): Promise<{ rows: NoahDeletedRow[]; total: number }> {
  const slug = input.patientSlug ?? null
  const chart = slug != null
  const fetchLimit = input.offset + input.limit
  await logUnclockedActions(dataSource, input.orgId, slug)

  const patientParams: unknown[] = [NOAH_ES_EHR_CODE, input.orgId]
  const actionParams: unknown[] = [input.orgId]
  const aliasParams: unknown[] = [input.orgId]
  if (slug != null) {
    patientParams.push(slug)
    actionParams.push(slug)
    aliasParams.push(slug)
  }
  if (!chart) {
    patientParams.push(fetchLimit)
    actionParams.push(fetchLimit)
    aliasParams.push(fetchLimit)
  }

  const patientLimited = chart ? patientSql(slug) : `${patientSql(slug)} LIMIT ?`
  const [patients, actions, aliases, patientCount, actionCount, aliasCount] = await Promise.all([
    dataSource.query(patientLimited, patientParams) as Promise<RawClock[]>,
    dataSource.query(actionSql(slug, !chart), actionParams) as Promise<RawClock[]>,
    dataSource.query(aliasSql(slug, !chart), aliasParams) as Promise<RawClock[]>,
    dataSource.query(
      `SELECT COUNT(*) AS n FROM cdr_patient p
         JOIN noah_es_guid_tombstone g
           ON g.org_id = p.org_id AND g.patient_id = p.id AND g.kind = 'deleted'
        WHERE p.org_id = ? AND p.noah_deleted_at IS NOT NULL${slug == null ? '' : ' AND p.slug = ?'}`,
      slug == null ? [input.orgId] : [input.orgId, slug],
    ) as Promise<Array<{ n: number | string }>>,
    dataSource.query(
      `SELECT COUNT(*) AS n
         FROM noah_es_action_locator l
         JOIN cdr_patient p ON p.id = l.patient_id AND p.org_id = l.org_id
         LEFT JOIN noah_es_action_tombstone a
           ON a.org_id = l.org_id AND a.action_id = l.action_id
         ${GUID_FALLBACK}
        WHERE l.org_id = ? AND l.removed_at IS NOT NULL
          AND (a.id IS NOT NULL OR g.id IS NOT NULL)${slug == null ? '' : ' AND p.slug = ?'}`,
      slug == null ? [input.orgId] : [input.orgId, slug],
    ) as Promise<Array<{ n: number | string }>>,
    dataSource.query(
      `SELECT COUNT(*) AS n
         FROM noah_es_guid_tombstone g
         JOIN cdr_patient p ON p.id = g.patient_id AND p.org_id = g.org_id
         JOIN cdr_patient survivor
           ON survivor.org_id = g.org_id
          AND (survivor.id = p.noah_merged_into_patient_id OR survivor.noah_patient_guid = g.merged_into_guid)
        WHERE g.org_id = ? AND g.kind = 'merged' AND g.patient_id IS NOT NULL${slug == null ? '' : ' AND p.slug = ?'}`,
      slug == null ? [input.orgId] : [input.orgId, slug],
    ) as Promise<Array<{ n: number | string }>>,
  ])

  const rows: NoahDeletedRow[] = []
  for (const row of patients) pushClock(rows, 'deleted_patient', row, 'cdr_patient')
  for (const row of actions) pushClock(rows, 'deleted_action', row, 'noah_es_action_locator')
  for (const row of aliases) pushClock(rows, 'merged_alias', row, 'noah_es_guid_tombstone')
  rows.sort(compareRows)
  const total =
    Number(patientCount[0]?.n ?? 0) + Number(actionCount[0]?.n ?? 0) + Number(aliasCount[0]?.n ?? 0)
  if (chart) return { rows, total }
  return { rows: rows.slice(input.offset, input.offset + input.limit), total }
}
