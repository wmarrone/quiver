import { describe, expect, it } from 'vitest'
import { extractPatientMeasurePatients } from '../ingestionRunSummary'

describe('extractPatientMeasurePatients', () => {
  it('parses patient_measure_patients from errors_summary', () => {
    const stats = extractPatientMeasurePatients({
      patient_measure_patients: [
        {
          patientEhrId: '599112',
          noahSessionsPatientEhrId: '599112',
          sessions: 15,
          actionsSeen: 103,
          actionsProjectable: 100,
          measuresWritten: 22,
          devicesEnriched: 0,
          skipped: 5,
          decodeFailures: 2,
          status: 'ok',
        },
      ],
    })
    expect(stats).toHaveLength(1)
    expect(stats[0]?.measuresWritten).toBe(22)
    expect(stats[0]?.sessions).toBe(15)
  })
})
