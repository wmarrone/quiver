import type { DataSource } from 'typeorm'
import type { NoahEsEvent } from '../../entities/NoahEsEvent'
import { applyPatientMerged } from './noahEsLifecycleWriter'

/**
 * Apply a PatientMerged webhook once normalizeEvent has populated merge_survivor_guid
 * from the confirmed References[Rel="DestinationId"] entry (QVR-73).
 * Notices lacking merge_survivor_guid or source resourceId still fail closed as
 * merge_parties_missing.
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
