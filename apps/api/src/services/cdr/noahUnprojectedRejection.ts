import { createHash } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type { NoahClinicalAction } from '../../cdr/adapters/suno/noahClinicalAction'
import { storedParseRejection } from '../../cdr/adapters/noahEs/noahParseRejection'
import { canonicalizeJson } from '../../cdr/adapters/suno/sunoPatientHashRecipe'
import { CdrSourceCapture } from '../../entities/CdrSourceCapture'
import type { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import type { Org } from '../../entities/Org'
import { upsertCdrSourceCapture } from './CdrCaptureUpsert'

/**
 * An action that produced no measure or device row still has to leave its parse
 * rejections somewhere a reviewer can see them. The stub is a metadata-only
 * capture on the action id. Its hash covers the stub body and the hash of each
 * rejected payload, so the same rejection on the next harvest is one row and a
 * different rejection on the same record is a new row. Version 2 keeps the new
 * hashes apart from the constant-hash stubs version 1 wrote.
 */
export const UNPROJECTED_STUB_HASH_VERSION = 2

type Rejections = NonNullable<NoahClinicalAction['rejections']>

function stubBody(clinical: NoahClinicalAction) {
  return canonicalizeJson({
    canonicalEhrId: clinical.canonicalEhrId,
    source: clinical.source,
    sourceUsed: clinical.sourceUsed,
  })
}

/** Exported so tests can pin the hash recipe. */
export function unprojectedStubHash(clinical: NoahClinicalAction, rejections: Rejections): string {
  const rejected = rejections
    .map((row) => ({
      reason: row.reason,
      byteSize: row.byteSize,
      payloadSha256: row.payloadSha256,
    }))
    .sort(
      (a, b) => a.payloadSha256.localeCompare(b.payloadSha256) || a.reason.localeCompare(b.reason),
    )
  return createHash('sha256')
    .update(JSON.stringify(canonicalizeJson({ body: stubBody(clinical), rejected })))
    .digest('hex')
}

export async function storeUnprojectedRejections(
  params: {
    dataSource: DataSource
    org: Org
    run: CdrIngestionRun
    clinical: NoahClinicalAction
  },
  rejections: Rejections,
): Promise<{ wasNew: boolean; slug: string } | null> {
  if (rejections.length === 0) return null
  const payloadHash = unprojectedStubHash(params.clinical, rejections)
  const key = {
    orgId: params.org.id,
    ehrSystem: params.org.ehrSystem!,
    ehrRecordKind: 'patient_measure',
    ehrRecordId: params.clinical.canonicalEhrId,
    hashVersion: UNPROJECTED_STUB_HASH_VERSION,
    payloadHash,
  }
  return params.dataSource.transaction(async (manager) => {
    const prior = await manager
      .getRepository(CdrSourceCapture)
      .findOne({ where: key, select: ['id', 'supersededAt'] })
    // A stub that a later clean harvest superseded comes back when the same
    // rejection returns, and it counts as new so it is logged once more.
    const revived = prior != null && prior.supersededAt != null
    const written = await upsertCdrSourceCapture(manager, {
      ...key,
      rawPayload: stubBody(params.clinical),
      parseRejections: rejections.map(storedParseRejection),
      runId: params.run.id,
      restoreCurrentPayload: true,
    })
    return { wasNew: written.wasNew || revived, slug: written.slug ?? written.captureId }
  })
}

/**
 * A later harvest of the same record decoded without a rejection. Any live
 * rejection stub for that record is stale: close it and drop its rejection list.
 * Only stub rows match. They carry `canonicalEhrId` in the body, which a real
 * measure capture does not, so a stored payload is never touched.
 */
export async function supersedeUnprojectedRejections(
  manager: EntityManager,
  input: { orgId: number; ehrSystem: number; canonicalEhrId: string },
): Promise<void> {
  await manager.query(
    `
    UPDATE cdr_source_capture
    SET raw_payload = NULL,
        parse_rejections_json = NULL,
        superseded_at = CURRENT_TIMESTAMP(3),
        updated_at = CURRENT_TIMESTAMP(3)
    WHERE org_id = ?
      AND ehr_system = ?
      AND ehr_record_kind = 'patient_measure'
      AND ehr_record_id = ?
      AND superseded_at IS NULL
      AND JSON_EXTRACT(raw_payload, '$.canonicalEhrId') IS NOT NULL
    `,
    [input.orgId, input.ehrSystem, input.canonicalEhrId],
  )
}
