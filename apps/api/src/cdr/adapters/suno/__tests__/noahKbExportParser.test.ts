import { describe, expect, it } from 'vitest'
import { parseNoahKbExportActionDate, parseNoahKbExportXml } from '../noahKbExportParser'
import { normalizeSunoPracticeTimezone } from '../sunoPracticeTimezone'

const MINIMAL_XML = `<?xml version="1.0" encoding="UTF-8"?>
<pt:NOAH_Patients_Export xmlns:pt="http://www.himsa.com/Measurement/PatientExport.xsd">
  <pt:Patient>
    <pt:Patient>
      <pt:NOAHPatientGUID>aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee</pt:NOAHPatientGUID>
      <pt:FirstName>Jane</pt:FirstName>
      <pt:LastName>Example</pt:LastName>
      <pt:DateofBirth>1980-05-15</pt:DateofBirth>
      <pt:Actions>
        <pt:Action>
          <pt:TypeOfData>Audiogram</pt:TypeOfData>
          <pt:Description>Test audiogram</pt:Description>
          <pt:ActionDate>2024-06-01T10:30:00</pt:ActionDate>
          <pt:PublicData>
            <HIMSAAudiometricStandard Version="500">
              <ToneThresholdAudiogram>
                <EarSide>Left</EarSide>
                <TonePoints>
                  <TonePoint>
                    <StimulusFrequency>1000</StimulusFrequency>
                    <StimulusLevel>25</StimulusLevel>
                  </TonePoint>
                </TonePoints>
              </ToneThresholdAudiogram>
            </HIMSAAudiometricStandard>
          </pt:PublicData>
        </pt:Action>
        <pt:Action>
          <pt:TypeOfData>Real Ear Messurement</pt:TypeOfData>
          <pt:Description>REUR left</pt:Description>
          <pt:ActionDate>2024-06-01T11:00:00</pt:ActionDate>
          <pt:PublicData>
            <HIMSARemStandard Version="500">
              <MeasurementType>RealEarUnaidedResponse</MeasurementType>
              <EarSide>Left</EarSide>
            </HIMSARemStandard>
          </pt:PublicData>
        </pt:Action>
      </pt:Actions>
    </pt:Patient>
  </pt:Patient>
</pt:NOAH_Patients_Export>`

describe('parseNoahKbExportXml', () => {
  it('parses inline fixture with patient and clinical actions', () => {
    const parsed = parseNoahKbExportXml(MINIMAL_XML)
    expect(parsed.patients).toHaveLength(1)
    expect(parsed.patients[0]?.noahPatientGuid).toBe('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee')
    expect(parsed.patients[0]?.actions).toHaveLength(2)
    expect(parsed.patients[0]?.actions[0]?.typeOfData).toBe('Audiogram')
  })
})

describe('parseNoahKbExportActionDate', () => {
  it('converts practice-local wall time using IANA timezone', () => {
    const parsed = parseNoahKbExportActionDate('2024-12-20T15:16:01', 'America/Chicago')
    expect(parsed?.toISOString()).toBe('2024-12-20T21:16:01.000Z')
  })

  it('falls back to UTC when no practice timezone configured', () => {
    const parsed = parseNoahKbExportActionDate('2024-12-20T15:16:01')
    expect(parsed?.toISOString()).toBe('2024-12-20T15:16:01.000Z')
  })

  it('passes through offset timestamps unchanged', () => {
    const parsed = parseNoahKbExportActionDate('2024-12-20T21:16:01Z', 'America/Chicago')
    expect(parsed?.toISOString()).toBe('2024-12-20T21:16:01.000Z')
  })
})

describe('normalizeSunoPracticeTimezone', () => {
  it('maps Suno us/central slug to America/Chicago', () => {
    expect(normalizeSunoPracticeTimezone('us/central')).toBe('America/Chicago')
  })
})
