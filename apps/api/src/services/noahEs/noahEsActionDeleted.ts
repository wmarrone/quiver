import type { DataSource } from 'typeorm'
import type { NoahEsEvent } from '../../entities/NoahEsEvent'
import { applyActionDeleted } from './noahEsLifecycleWriter'

export async function handleNoahEsActionDeleted(
  dataSource: DataSource,
  input: { orgId: number; connectionId: number; event: NoahEsEvent },
): Promise<string> {
  const actionId = input.event.resourceId?.trim()
  if (actionId == null || actionId.length === 0) return 'action_delete_pending'
  const result = await applyActionDeleted(dataSource, {
    orgId: input.orgId,
    connectionId: input.connectionId,
    eventId: input.event.id,
    actionId,
    transmissionAt: input.event.transmissionAt,
  })
  return result.outcome
}
