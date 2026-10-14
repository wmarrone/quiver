import type { EntityManager } from 'typeorm'

const DATA_TYPE_MAX = 65535

/**
 * Record which patient an action belongs to. Not part of the capture payload,
 * so the capture hash does not change.
 */
export async function upsertNoahEsActionLocator(
  manager: EntityManager,
  input: {
    orgId: number
    actionId: string
    patientId: number
    sessionId: string | null
    dataType: number | null
  },
): Promise<void> {
  const dataType =
    input.dataType != null && input.dataType >= 0 && input.dataType <= DATA_TYPE_MAX
      ? input.dataType
      : null
  await manager.query(
    `INSERT INTO noah_es_action_locator
       (org_id, action_id, patient_id, session_id, data_type)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       patient_id = VALUES(patient_id),
       session_id = VALUES(session_id),
       data_type = VALUES(data_type),
       updated_at = CURRENT_TIMESTAMP(3)`,
    [input.orgId, input.actionId, input.patientId, input.sessionId, dataType],
  )
}

export function readNoahEsActionDataType(body: unknown): number | null {
  if (body == null || typeof body !== 'object' || Array.isArray(body)) return null
  const record = body as Record<string, unknown>
  for (const key of ['dataTypeCode', 'DataTypeCode']) {
    const value = record[key]
    if (
      typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= 0 &&
      value <= DATA_TYPE_MAX
    ) {
      return value
    }
    if (typeof value === 'string' && /^\d+$/.test(value)) {
      const parsed = Number(value)
      if (parsed <= DATA_TYPE_MAX) return parsed
    }
  }
  return null
}
