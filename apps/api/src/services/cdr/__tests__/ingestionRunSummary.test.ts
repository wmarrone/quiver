import { describe, expect, it } from 'vitest'
import {
  extractNoahKbImport,
  extractPatientMeasurePatients,
  extractPatientMeasurePatientsOmitted,
  extractRunFatal,
} from '../ingestionRunSummary'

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

  it('stays array-only and ignores a wrapped object', () => {
    expect(
      extractPatientMeasurePatients({
        patient_measure_patients: { items: [], truncated: true, omitted: 3 },
      }),
    ).toEqual([])
  })
})

describe('extractPatientMeasurePatientsOmitted', () => {
  it('reads the sibling omitted count and ignores non-positive values', () => {
    expect(extractPatientMeasurePatientsOmitted({ omitted: 12, truncated: true })).toBe(12)
    expect(extractPatientMeasurePatientsOmitted({ omitted: 0 })).toBe(0)
    expect(extractPatientMeasurePatientsOmitted({ patient_measure_patients: [] })).toBe(0)
    expect(extractPatientMeasurePatientsOmitted(null)).toBe(0)
  })
})

describe('extractNoahKbImport', () => {
  it('parses noah_kb_import from errors_summary', () => {
    const stats = extractNoahKbImport({
      fatal: 'Parse error at line 1',
      noah_kb_import: {
        patientsSeen: 120,
        patientsMatched: 112,
        patientsSkipped: 8,
        patientsAmbiguous: 0,
        patientsMissingDob: 2,
        patientsEmpty: 1,
        noahPatientGuidWritten: 50,
        actionsSeen: 450,
        actionsProjectable: 440,
        measuresWritten: 380,
        actionsSkipped: 10,
        decodeFailures: 3,
        contentDedupSkips: 5,
        actionsSkippedByScope: { fitg: 100, device: 20 },
      },
    })
    expect(stats?.patientsMatched).toBe(112)
    expect(stats?.measuresWritten).toBe(380)
    expect(stats?.actionsSkippedByScope.fitg).toBe(100)
  })

  it('returns null when noah_kb_import is absent', () => {
    expect(extractNoahKbImport(null)).toBeNull()
    expect(extractNoahKbImport({})).toBeNull()
  })
})

describe('extractRunFatal', () => {
  it('returns trimmed fatal message when present', () => {
    expect(extractRunFatal({ fatal: '  XML too large  ' })).toBe('XML too large')
  })

  it('returns null when fatal is missing or empty', () => {
    expect(extractRunFatal(null)).toBeNull()
    expect(extractRunFatal({ fatal: '   ' })).toBeNull()
  })
})
