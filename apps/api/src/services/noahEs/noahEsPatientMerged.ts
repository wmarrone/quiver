import type { DataSource } from 'typeorm'
import type { NoahEsEvent } from '../../entities/NoahEsEvent'
import { applyPatientMerged } from './noahEsLifecycleWriter'

/**
 * The PatientMerged payload shape is not confirmed. Do not guess which stored
 * rel is the survivor. A later parser sets merge_survivor_guid and requeues.
 */
export async function handleNoahEsPatientMerged(
  dataSource: DataSource,
  input: { orgId: number; connectionId: number; event: NoahEsEvent },
): Promise<string> {
  if (input.event.mergeSurvivorGuid == null) return 'merge_parties_missing'
  const source = input.event.resourceId?.trim()
  if (source == null || source.length === 0) return 'merge_parties_missing'
  const result = await applyPatientMerged(dataSource, {
    orgId: input.orgId,
    connectionId: input.connectionId,
    eventId: input.event.id,
    sourceGuid: source,
    survivorGuid: input.event.mergeSurvivorGuid,
    transmissionAt: input.event.transmissionAt,
  })
  return result.outcome
}

/**
 * Connection-scoped conditional requeue for PatientMerged rows previously parked
 * as merge_parties_missing once merge_survivor_guid has been populated.
 * Idempotent: a second call changes zero rows because status/outcome are cleared.
 */
export async function requeueMergePartiesMissing(
  dataSource: DataSource,
  connectionId: number,
  now: Date = new Date(),
): Promise<number> {
  const result = (await dataSource.query(
    `
    UPDATE noah_es_event
       SET status = 'pending',
           outcome = NULL,
           attempt = 0,
           available_at = ?,
           heartbeat_at = NULL,
           claimed_at = NULL,
           finished_at = NULL,
           claimed_by = NULL,
           run_id = NULL,
           last_error = NULL
     WHERE connection_id = ?
       AND event_type = 'PatientMerged'
       AND status = 'failed'
       AND outcome = 'merge_parties_missing'
       AND merge_survivor_guid IS NOT NULL
    `,
    [now, connectionId],
  )) as { affectedRows?: number } | undefined
  return typeof result?.affectedRows === 'number' ? result.affectedRows : 0
}
