import type { DataSource, EntityManager } from 'typeorm'
import { enqueueVcpPrecompute, type VcpPrecomputeOrigin } from '../workQueue/scheduledWorkQueue'

export type ConcessionMappingRevision = {
  currentRevision: number
  recomputedRevision: number
  recomputingRevision: number | null
  updatedAt: Date | null
}

type RevisionRow = {
  currentRevision: string | number
  recomputedRevision: string | number
  recomputingRevision: string | number | null
  updatedAt: Date | string | null
}

const ZERO: ConcessionMappingRevision = {
  currentRevision: 0,
  recomputedRevision: 0,
  recomputingRevision: null,
  updatedAt: null,
}

function asNumber(value: string | number | null | undefined): number {
  if (value == null) return 0
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : 0
}

export async function readRevision(
  db: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
  orgId: number,
): Promise<ConcessionMappingRevision> {
  // A unit stub with no query has no mapping row. A real DataSource always has query.
  if (typeof db.query !== 'function') return { ...ZERO }
  const rows = (await db.query(
    `
    SELECT current_revision AS currentRevision,
           recomputed_revision AS recomputedRevision,
           recomputing_revision AS recomputingRevision,
           updated_at AS updatedAt
      FROM cdr_concession_mapping_revision
     WHERE org_id = ?
    `,
    [orgId],
  )) as RevisionRow[]
  const row = rows[0]
  if (row == null) return ZERO
  return {
    currentRevision: asNumber(row.currentRevision),
    recomputedRevision: asNumber(row.recomputedRevision),
    recomputingRevision: row.recomputingRevision == null ? null : asNumber(row.recomputingRevision),
    updatedAt: row.updatedAt == null ? null : new Date(row.updatedAt),
  }
}

export function isDirty(revision: ConcessionMappingRevision): boolean {
  return revision.currentRevision > revision.recomputedRevision
}

/** Advance the org's mapping revision by one. Returns the new current revision. */
export async function bumpRevision(em: EntityManager, orgId: number): Promise<number> {
  await em.query(
    `
    INSERT INTO cdr_concession_mapping_revision (
      org_id, current_revision, recomputed_revision, recomputing_revision, updated_at
    ) VALUES (?, 1, 0, NULL, CURRENT_TIMESTAMP(3))
    ON DUPLICATE KEY UPDATE
      current_revision = current_revision + 1,
      updated_at = CURRENT_TIMESTAMP(3)
    `,
    [orgId],
  )
  const revision = await readRevision(em, orgId)
  return revision.currentRevision
}

export async function markRecomputing(
  db: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
  orgId: number,
  revision: number,
): Promise<void> {
  await db.query(
    `
    UPDATE cdr_concession_mapping_revision
       SET recomputing_revision = ?
     WHERE org_id = ?
    `,
    [revision, orgId],
  )
}

/**
 * Record that `revision` was rewritten. Never moves recomputed_revision
 * backwards. A current revision past `revision` stays dirty.
 */
export async function markRecomputed(
  db: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
  orgId: number,
  revision: number,
): Promise<void> {
  await db.query(
    `
    UPDATE cdr_concession_mapping_revision
       SET recomputed_revision = GREATEST(recomputed_revision, ?),
           recomputing_revision = IF(current_revision = ?, NULL, recomputing_revision)
     WHERE org_id = ?
    `,
    [revision, revision, orgId],
  )
}

export async function listDirtyOrgs(
  dataSource: DataSource,
): Promise<Array<ConcessionMappingRevision & { orgId: number }>> {
  const rows = (await dataSource.query(
    `
    SELECT org_id AS orgId,
           current_revision AS currentRevision,
           recomputed_revision AS recomputedRevision,
           recomputing_revision AS recomputingRevision,
           updated_at AS updatedAt
      FROM cdr_concession_mapping_revision
     WHERE current_revision > recomputed_revision
    `,
  )) as Array<RevisionRow & { orgId: string | number }>
  return rows.map((row) => ({
    orgId: asNumber(row.orgId),
    currentRevision: asNumber(row.currentRevision),
    recomputedRevision: asNumber(row.recomputedRevision),
    recomputingRevision: row.recomputingRevision == null ? null : asNumber(row.recomputingRevision),
    updatedAt: row.updatedAt == null ? null : new Date(row.updatedAt),
  }))
}

export async function reconcileOrg(
  dataSource: DataSource,
  orgId: number,
  input: {
    origin: VcpPrecomputeOrigin
    requestedByUserId: number | null
    actingAsUserId: number | null
  },
): Promise<void> {
  const revision = await readRevision(dataSource, orgId)
  if (!isDirty(revision)) return
  await enqueueVcpPrecompute(dataSource, {
    orgId,
    origin: input.origin,
    requestedByUserId: input.requestedByUserId,
    actingAsUserId: input.actingAsUserId,
    recordJobAudit: input.requestedByUserId == null,
  })
}

const STALE_MS = 24 * 60 * 60 * 1000

/** Nightly entrypoint only. Enqueues a system reconcile for each dirty org. */
export async function reconcileAll(dataSource: DataSource): Promise<void> {
  const dirty = await listDirtyOrgs(dataSource)
  for (const row of dirty) {
    await enqueueVcpPrecompute(dataSource, {
      orgId: row.orgId,
      origin: 'concession-mapping-reconcile',
      requestedByUserId: null,
      actingAsUserId: null,
    })
  }
  const cutoff = Date.now() - STALE_MS
  const stale = dirty.filter((row) => row.updatedAt != null && row.updatedAt.getTime() < cutoff)
  if (stale.length > 0) {
    console.error(
      `[concession-mapping] dirty-orgs count=${stale.length} orgIds=${stale.map((row) => row.orgId).join(',')}`,
    )
  }
}
