import { describe, expect, it } from 'vitest'
import {
  collectNoahSessionsForPatient,
  extractSunoNoahSessionsPatientEhrId,
} from '../sunoNoahPatientId'
import type { SunoClient } from '../SunoClient'

describe('extractSunoNoahSessionsPatientEhrId', () => {
  it('returns noah_patient_id when list id is numeric', () => {
    expect(
      extractSunoNoahSessionsPatientEhrId(
        {
          id: 202,
          noah_patient_id: '58ea7789-fc4a-4d34-a29a-be3d2ff1491b',
        },
        '202',
      ),
    ).toBe('58ea7789-fc4a-4d34-a29a-be3d2ff1491b')
  })

  it('does not trust top-level patient_id', () => {
    expect(
      extractSunoNoahSessionsPatientEhrId(
        {
          id: 202,
          patient_id: '58ea7789-fc4a-4d34-a29a-be3d2ff1491b',
        },
        '202',
      ),
    ).toBeNull()
  })

  it('returns null when no alternate id exists', () => {
    expect(extractSunoNoahSessionsPatientEhrId({ id: 440824 }, '440824')).toBeNull()
  })
})

describe('collectNoahSessionsForPatient', () => {
  it('retries noah-sessions with patient_id from detail when list id returns empty', async () => {
    const listId = '202'
    const uuid = '58ea7789-fc4a-4d34-a29a-be3d2ff1491b'
    const session = { id: 1, noah_actions: [{ id: 9, data_type: 1 }] }

    const client = {
      async *listNoahSessionsForPatient(patientEhrId: string) {
        if (patientEhrId === uuid) yield session
      },
      async getPatient(patientEhrId: string) {
        expect(patientEhrId).toBe(listId)
        return { id: 202, noah_patient_id: uuid }
      },
    } as unknown as SunoClient

    const result = await collectNoahSessionsForPatient(client, listId)
    expect(result.noahSessionsPatientEhrId).toBe(uuid)
    expect(result.sessions).toHaveLength(1)
  })
})
