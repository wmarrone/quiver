import type { EntityManager } from 'typeorm'

/**
 * Verifies inside the write transaction that `(snapshotSlug, snapshotVersion)` belongs
 * to `(orgId, patientId)` (QVR-222 AC 15, BH222S-1).
 *
 * Uses existing `UQ_cdr_intake_snapshot_slug` + `cdr_intake_snapshot_link` PK/org-patient
 * indexes (zero new indexes). Returns a boolean so callers return one identical `400`
 * whether the slug is missing, wrong-version, cross-patient, or cross-org (no probe).
 */
export async function verifyPatientIntakeSnapshotWithManager(
  em: EntityManager,
  params: {
    readonly orgId: number
    readonly patientId: number
    readonly snapshotSlug: string
    readonly snapshotVersion: number
  },
): Promise<boolean> {
  const rows = (await em.query(
    `SELECT 1 AS ok
     FROM cdr_intake_snapshot s
     INNER JOIN cdr_intake_snapshot_link l ON l.snapshot_id = s.id
     WHERE s.org_id = ?
       AND s.slug = ?
       AND s.snapshot_version = ?
       AND l.org_id = ?
       AND l.patient_id = ?
     LIMIT 1`,
    [params.orgId, params.snapshotSlug, params.snapshotVersion, params.orgId, params.patientId],
  )) as Array<{ ok?: unknown }>
  return rows.length > 0
}
