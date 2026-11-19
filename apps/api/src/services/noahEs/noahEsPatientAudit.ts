/**
 * Patient-scoped audit payloads for a NOAH ES event.
 * `details` carry the event id and numeric counts. No guid.
 */
export function noahEsActionWriteAudit(input: {
  orgId: number
  patientId: number
  eventId: string
}): {
  action: 'noah_es.action.write'
  actorUserId: null
  actorOrgId: number
  effectiveOrgId: number
  resourceType: 'cdr_patient'
  resourceId: number
  details: { eventId: string }
  ipAddress: string
  requestPath: string
  requestMethod: string
} {
  return {
    action: 'noah_es.action.write',
    actorUserId: null,
    actorOrgId: input.orgId,
    effectiveOrgId: input.orgId,
    resourceType: 'cdr_patient',
    resourceId: input.patientId,
    details: { eventId: input.eventId },
    ipAddress: '127.0.0.1',
    requestPath: '/internal/noah-es-event-drain',
    requestMethod: 'POST',
  }
}

export function noahEsLifecyclePatientAudits(input: {
  orgId: number
  eventId: string
  outcome: string
  patientIds: readonly number[]
  movedActions: number
  movedMeasures: number
  measureKeptOnSource: number
}): Array<{
  action: 'noah_es.lifecycle.apply'
  actorUserId: null
  actorOrgId: number
  effectiveOrgId: number
  resourceType: 'cdr_patient'
  resourceId: number
  details: Record<string, unknown>
  ipAddress: string
}> {
  const details: Record<string, unknown> = { outcome: input.outcome, eventId: input.eventId }
  if (input.movedActions > 0 || input.movedMeasures > 0 || input.measureKeptOnSource > 0) {
    details.movedActions = input.movedActions
    details.movedMeasures = input.movedMeasures
    details.measureKeptOnSource = input.measureKeptOnSource
  }
  const ids: number[] = []
  for (const patientId of input.patientIds) {
    if (!ids.includes(patientId)) ids.push(patientId)
  }
  return ids.map((patientId) => ({
    action: 'noah_es.lifecycle.apply',
    actorUserId: null,
    actorOrgId: input.orgId,
    effectiveOrgId: input.orgId,
    resourceType: 'cdr_patient',
    resourceId: patientId,
    details: { ...details },
    ipAddress: '',
  }))
}
