import type { DataSource } from 'typeorm'
import type { NoahEsEvent } from '../../entities/NoahEsEvent'
import { applyPatientDeleted } from './noahEsLifecycleWriter'

export async function handleNoahEsPatientDeleted(
  dataSource: DataSource,
  input: { orgId: number; connectionId: number; event: NoahEsEvent },
): Promise<string> {
  const guid = input.event.resourceId?.trim()
  if (guid == null || guid.length === 0) return 'delete_pending'
  const result = await applyPatientDeleted(dataSource, {
    orgId: input.orgId,
    connectionId: input.connectionId,
    eventId: input.event.id,
    guid,
    transmissionAt: input.event.transmissionAt,
  })
  return result.outcome
}
