import { describe, expect, it } from 'vitest'
import { noahEsActionWriteAudit, noahEsLifecyclePatientAudits } from '../noahEsPatientAudit'

describe('NOAH ES patient audit payloads', () => {
  it('names the patient and the event id, and no guid', () => {
    const written = noahEsActionWriteAudit({ orgId: 4, patientId: 11, eventId: '42' })
    expect(written.action).toBe('noah_es.action.write')
    expect(written.resourceType).toBe('cdr_patient')
    expect(written.resourceId).toBe(11)
    expect(written.actorUserId).toBeNull()
    expect(written.details).toEqual({ eventId: '42' })
    expect(JSON.stringify(written).toLowerCase()).not.toContain('guid')

    const merged = noahEsLifecyclePatientAudits({
      orgId: 4,
      eventId: '42',
      outcome: 'patient_merged',
      patientIds: [11, 22, 11],
      movedActions: 1,
      movedMeasures: 2,
      measureKeptOnSource: 3,
    })
    expect(merged.map((row) => row.resourceId)).toEqual([11, 22])
    expect(
      merged.every((row) => row.resourceType === 'cdr_patient' && row.actorUserId === null),
    ).toBe(true)
    expect(merged[0]?.details).toEqual({
      outcome: 'patient_merged',
      eventId: '42',
      movedActions: 1,
      movedMeasures: 2,
      measureKeptOnSource: 3,
    })
    expect(JSON.stringify(merged).toLowerCase()).not.toContain('guid')

    const quiet = noahEsLifecyclePatientAudits({
      orgId: 4,
      eventId: '7',
      outcome: 'patient_deleted',
      patientIds: [11],
      movedActions: 0,
      movedMeasures: 0,
      measureKeptOnSource: 0,
    })
    expect(quiet[0]?.details).toEqual({ outcome: 'patient_deleted', eventId: '7' })
    const kept = noahEsLifecyclePatientAudits({
      orgId: 4,
      eventId: '7',
      outcome: 'patient_merged',
      patientIds: [11],
      movedActions: 0,
      movedMeasures: 0,
      measureKeptOnSource: 1,
    })
    expect(kept[0]?.details).toMatchObject({ measureKeptOnSource: 1 })
    const moved = noahEsLifecyclePatientAudits({
      orgId: 4,
      eventId: '7',
      outcome: 'patient_merged',
      patientIds: [11],
      movedActions: 0,
      movedMeasures: 2,
      measureKeptOnSource: 0,
    })
    expect(moved[0]?.details).toMatchObject({ movedMeasures: 2 })
  })
})
