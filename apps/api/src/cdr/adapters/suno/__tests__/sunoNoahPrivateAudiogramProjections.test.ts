import { afterEach, describe, expect, it } from 'vitest'
import { parseNoahXmlToJson } from '../sunoNoahXmlDecode'
import {
  enrichAudgFromPrivateBlob,
  pickBetterAudg,
  projectAudgFromPrivateData,
  scoreAudgProjection,
} from '../sunoNoahPrivateAudiogramProjections'
import { projectAudgFromHimsa } from '../sunoNoahHimsaProjections'
import { buildMeasureCaptureFromNoahAction } from '../sunoPatientMeasureProjections'
import { setActiveAudgReferenceTableForTests } from '../../../audiogram/splConversion/referenceTable'
import { STUB_AUDG_REFERENCE_TABLE } from '../../../audiogram/splConversion/__tests__/fixtures/stubReferenceTable'

const MINIMAL_PRIVATE_XML = `<?xml version="1.0"?>
<PrivateDataAudiogram_Rev5>
  <PuretoneAudiometryExam>
    <DeviceCalibrationDate>2024-07-26T00:00:00</DeviceCalibrationDate>
    <Traces>
      <PuretoneAudiometry_Trace>
        <Parameters>
          <StimulusSide>Right</StimulusSide>
          <StimulusOutput>AC</StimulusOutput>
          <HACondition>UNAIDED</HACondition>
        </Parameters>
        <Points>
          <PuretoneAudiometry_Point>
            <StimulusFrequency>250</StimulusFrequency>
            <StimulusDBLevel>30</StimulusDBLevel>
            <Masked>false</Masked>
            <NoResponse>false</NoResponse>
          </PuretoneAudiometry_Point>
          <PuretoneAudiometry_Point>
            <StimulusFrequency>1000</StimulusFrequency>
            <StimulusDBLevel>45</StimulusDBLevel>
            <Masked>false</Masked>
            <NoResponse>false</NoResponse>
          </PuretoneAudiometry_Point>
        </Points>
      </PuretoneAudiometry_Trace>
      <PuretoneAudiometry_Trace>
        <Parameters>
          <StimulusSide>Left</StimulusSide>
          <StimulusOutput>AC</StimulusOutput>
          <HACondition>UNAIDED</HACondition>
        </Parameters>
        <Points>
          <PuretoneAudiometry_Point>
            <StimulusFrequency>250</StimulusFrequency>
            <StimulusDBLevel>25</StimulusDBLevel>
            <Masked>false</Masked>
            <NoResponse>false</NoResponse>
          </PuretoneAudiometry_Point>
        </Points>
      </PuretoneAudiometry_Trace>
      <PuretoneAudiometry_Trace>
        <Parameters>
          <StimulusSide>Right</StimulusSide>
          <StimulusOutput>BC</StimulusOutput>
          <HACondition>UNAIDED</HACondition>
        </Parameters>
        <Points>
          <PuretoneAudiometry_Point>
            <StimulusFrequency>500</StimulusFrequency>
            <StimulusDBLevel>20</StimulusDBLevel>
            <Masked>true</Masked>
            <NoResponse>false</NoResponse>
          </PuretoneAudiometry_Point>
        </Points>
      </PuretoneAudiometry_Trace>
      <PuretoneAudiometry_Trace>
        <Parameters>
          <StimulusSide>Left</StimulusSide>
          <StimulusOutput>BC</StimulusOutput>
          <HACondition>UNAIDED</HACondition>
        </Parameters>
        <Points>
          <PuretoneAudiometry_Point>
            <StimulusFrequency>500</StimulusFrequency>
            <StimulusDBLevel>15</StimulusDBLevel>
            <Masked>true</Masked>
            <NoResponse>false</NoResponse>
          </PuretoneAudiometry_Point>
        </Points>
      </PuretoneAudiometry_Trace>
    </Traces>
  </PuretoneAudiometryExam>
</PrivateDataAudiogram_Rev5>`

const USELESS_HIMSA = {
  HIMSAAudiometricStandard: {
    '@Version': '500',
    ToneThresholdAudiogram: [
      {
        TonePoints: [
          {
            StimulusFrequency: '250',
            StimulusLevel: '30',
            TonePointStatus: 'Normal',
            Masked: 'false',
          },
        ],
      },
      {
        TonePoints: [
          {
            StimulusFrequency: '250',
            StimulusLevel: '25',
            TonePointStatus: 'Normal',
            Masked: 'false',
          },
        ],
      },
    ],
  },
}

describe('sunoNoahPrivateAudiogramProjections', () => {
  it('projects ear side and conduction from private XML', () => {
    const parsed = parseNoahXmlToJson(MINIMAL_PRIVATE_XML)
    expect(parsed).not.toBeNull()
    const audg = projectAudgFromPrivateData(parsed!)
    expect(audg?.projectionSource).toBe('private_blob')
    expect(audg?.ears).toHaveLength(4)
    expect(audg?.ears[0]).toMatchObject({ earSide: 'right', stimulusOutput: 'AC' })
    expect(audg?.ears[1]).toMatchObject({ earSide: 'left', stimulusOutput: 'AC' })
    expect(audg?.ears[2]).toMatchObject({ earSide: 'right', stimulusOutput: 'BC' })
    expect(audg?.ears[3]).toMatchObject({ earSide: 'left', stimulusOutput: 'BC' })
    expect(audg?.ears[2]?.tonePoints[0]?.masked).toBe(true)
  })

  it('pickBetterAudg prefers private when HIMSA lacks ear metadata', () => {
    const himsa = projectAudgFromHimsa(USELESS_HIMSA, 'unknown')
    expect(himsa?.ears.every((e) => e.earSide === 'unknown')).toBe(true)
    expect(scoreAudgProjection(himsa)).toBeLessThan(
      scoreAudgProjection(projectAudgFromPrivateData(parseNoahXmlToJson(MINIMAL_PRIVATE_XML)!)),
    )

    const parsed = parseNoahXmlToJson(MINIMAL_PRIVATE_XML)!
    const { audg, usedPrivate } = pickBetterAudg(himsa, projectAudgFromPrivateData(parsed))
    expect(usedPrivate).toBe(true)
    expect(audg?.ears[0]?.earSide).toBe('right')
    expect(audg?.ears[0]?.stimulusOutput).toBe('AC')
  })

  it('enrichAudgFromPrivateBlob uses privateBlob on action', () => {
    const action = {
      id: 9001,
      data_type: 1,
      action_date: '2024-12-20T20:00:00Z',
      decoded_detail_data: USELESS_HIMSA,
      detail_data: {
        privateBlob: Buffer.from(MINIMAL_PRIVATE_XML).toString('base64'),
      },
    }
    const himsa = projectAudgFromHimsa(USELESS_HIMSA, 'unknown')
    const { audg, usedPrivate } = enrichAudgFromPrivateBlob(action, himsa)
    expect(usedPrivate).toBe(true)
    expect(audg?.projectionSource).toBe('private_blob')
    expect(audg?.ears.some((e) => e.earSide === 'left' && e.stimulusOutput === 'BC')).toBe(true)
  })

  describe('QVR-75 SPL-to-HL projection from private blob', () => {
    afterEach(() => {
      setActiveAudgReferenceTableForTests(undefined)
    })

    function projectPrivateSplAction() {
      setActiveAudgReferenceTableForTests(STUB_AUDG_REFERENCE_TABLE)
      const privateSplXml = `<?xml version="1.0"?>
<PrivateDataAudiogram_Rev5>
  <PuretoneAudiometryExam>
    <Traces>
      <PuretoneAudiometry_Trace>
        <Parameters>
          <StimulusSide>Right</StimulusSide>
          <StimulusOutput>FreeFieldRight</StimulusOutput>
          <StimulusdBWeighting>SPL</StimulusdBWeighting>
          <HACondition>UNAIDED</HACondition>
        </Parameters>
        <Points>
          <PuretoneAudiometry_Point>
            <StimulusFrequency>1000</StimulusFrequency>
            <StimulusDBLevel>80</StimulusDBLevel>
            <Masked>false</Masked>
            <NoResponse>false</NoResponse>
          </PuretoneAudiometry_Point>
        </Points>
      </PuretoneAudiometry_Trace>
    </Traces>
  </PuretoneAudiometryExam>
</PrivateDataAudiogram_Rev5>`
      const projected = buildMeasureCaptureFromNoahAction(
        {
          id: 9002,
          action_id: '33333333-3333-3333-3333-333333333333',
          data_type: 1,
          action_date: '2025-01-10T10:00:00Z',
          decoded_detail_data: USELESS_HIMSA,
          detail_data: {
            privateBlob: Buffer.from(privateSplXml, 'utf8').toString('base64'),
          },
        },
        { session_id: 13, session_date: '2025-01-10' },
        '100',
      )
      return projected?.partial.data as {
        ears: Array<{ tonePoints: Array<Record<string, unknown>> }>
      }
    }

    it('QVR-75-AC6: conversion leaves levelDb and levelUnit unchanged', () => {
      const data = projectPrivateSplAction()
      const point = data.ears[0]?.tonePoints[0]
      expect(point?.levelDb).toBe(80)
      expect(point?.levelUnit).toBe('spl')
      expect(point?.hearingLevelDbConverted).toBe(25)
    })

    it('QVR-75-AC7: stores provenance on the converted point', () => {
      const data = projectPrivateSplAction()
      const point = data.ears[0]?.tonePoints[0]
      expect(point?.conversion).toEqual({
        source: 'iso_389_7',
        edition: 'iso_389_7_2019',
        tableId: 'stub_not_a_standard',
        tableVersion: '0.0.0-stub',
        lookup: {
          frequencyHz: 1000,
          transducer: 'sound_field',
        },
      })
    })
  })
})
