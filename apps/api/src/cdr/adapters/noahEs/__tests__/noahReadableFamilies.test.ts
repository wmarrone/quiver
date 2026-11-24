import {
  NOAH_ES_DATA_TYPES,
  noahActionReadableResponseSchema,
  type NoahReadableFamilyId,
  type NoahReadableOutcome,
} from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { isParsedNoahXml, parseNoahXmlToJson } from '../../suno/sunoNoahXmlDecode'
import { NOAH_READABLE_FAMILIES } from '../noahReadableFamilies'
import { NOAH_DATA_TYPE_DECISIONS } from '../noahReadableRegistry'
import { buildNoahRecordForest } from '../noahRecordTree'
import { buildNoahReadableView } from '../noahReadableView'

function readable(xml: string, dataType: number, privateSlot = false): NoahReadableOutcome {
  const parsed = parseNoahXmlToJson(xml)
  if (!isParsedNoahXml(parsed)) throw new Error('fixture did not parse')
  const outcome = buildNoahReadableView({
    forest: buildNoahRecordForest(parsed.document),
    dataType,
    privateSlot,
  })
  noahActionReadableResponseSchema.parse({ captureSlug: 'capslug', outcome })
  return outcome
}

function table(outcome: NoahReadableOutcome, title: string) {
  if (outcome.kind !== 'view') throw new Error(`expected a view, got ${outcome.reason}`)
  const found = outcome.sections.find(
    (section) => section.kind === 'table' && section.title === title,
  )
  if (found?.kind !== 'table') throw new Error(`no table ${title}`)
  return found
}

/** Opaque private bytes: long base64 the record forest classifies as Encrypted. */
const OPAQUE = 'QUJD'.repeat(40)

const ADMITTANCE_XML =
  '<AcousticImpedanceCompleteMeasurement>' +
  '<TympanogramTest><EarSide>Left</EarSide><TestUnnamedValue>UNNAMED-MARKER</TestUnnamedValue>' +
  '<Reflex><StimulusFrequency>1000</StimulusFrequency><StimulusLevel>90</StimulusLevel><ReflexPresent>true</ReflexPresent></Reflex>' +
  '<Reflex><Frequency>2000</Frequency><Level>95</Level><Present>false</Present></Reflex>' +
  '</TympanogramTest>' +
  '<TympanogramTest><EarSide>Right</EarSide>' +
  '<Reflex><StimulusFrequency>500</StimulusFrequency><StimulusLevel>85</StimulusLevel><ReflexPresent>true</ReflexPresent></Reflex>' +
  '</TympanogramTest>' +
  '</AcousticImpedanceCompleteMeasurement>'

const SELECTION_XML =
  '<HearingInstrumentSelection><InstrumentTypeName>Test instrument type</InstrumentTypeName>' +
  '<SerialNumber>TEST-SERIAL-1</SerialNumber><TestUnnamedValue>UNNAMED-MARKER</TestUnnamedValue>' +
  '</HearingInstrumentSelection>'

const FITTING_XML =
  '<HearingInstrumentFitting ValidatedByNOAH="true" ConvertedFromDataStandard="false">' +
  '<ProductName>Test product</ProductName><InstrumentTypeName>Test instrument type</InstrumentTypeName>' +
  '<Side>Left</Side><TestUnnamedGain>UNNAMED-MARKER</TestUnnamedGain>' +
  `<PrivateFittingData>${OPAQUE}</PrivateFittingData>` +
  '</HearingInstrumentFitting>'

/** One fixture per family id. Typed by the id list, so a new family without a fixture does not compile. */
const FAMILY_FIXTURES: Record<NoahReadableFamilyId, string> = {
  admittance: ADMITTANCE_XML,
  hearing_instrument_selection: SELECTION_XML,
  hearing_instrument_fitting: FITTING_XML,
}

describe('every family descriptor', () => {
  it('has a fixture that renders a registered section for each of its codes', () => {
    const ids = Object.keys(NOAH_READABLE_FAMILIES) as NoahReadableFamilyId[]
    expect(ids.length).toBeGreaterThan(0)
    for (const id of ids) {
      const fixture = FAMILY_FIXTURES[id]
      expect(fixture, id).toBeDefined()
      const codes = NOAH_ES_DATA_TYPES.filter((code) => {
        const decision = NOAH_DATA_TYPE_DECISIONS[code]
        return decision.kind === 'family' && decision.family === id
      })
      expect(codes.length, id).toBeGreaterThan(0)
      for (const code of codes) {
        const outcome = readable(fixture, code)
        expect(outcome, `${id} ${code}`).toMatchObject({ kind: 'view', family: id })
        if (outcome.kind !== 'view') continue
        expect(outcome.sections.some((section) => section.kind !== 'notice')).toBe(true)
      }
    }
  })
})

describe('admittance family (15, 16)', () => {
  const xml = ADMITTANCE_XML

  it('is registered for both admittance codes', () => {
    expect(NOAH_READABLE_FAMILIES.admittance?.id).toBe('admittance')
    for (const code of [15, 16]) {
      expect(readable(xml, code)).toMatchObject({ kind: 'view', family: 'admittance' })
    }
  })

  it('titles the view with the official type name', () => {
    expect(readable(xml, 15)).toMatchObject({ title: 'Admittance, left ear' })
    expect(readable(xml, 16)).toMatchObject({ title: 'Admittance, right ear' })
  })

  it('lists each tympanogram test by ear side', () => {
    const tests = table(readable(xml, 16), 'tympanometry')
    expect(tests.columns).toEqual([{ id: 'ear_side', label: 'Ear side' }])
    expect(tests.rows).toEqual([
      [{ kind: 'text', text: 'Left' }],
      [{ kind: 'text', text: 'Right' }],
    ])
  })

  it('lists every reflex with its ear side, under either recorded name', () => {
    const reflexes = table(readable(xml, 16), 'Reflex')
    expect(reflexes.columns).toEqual([
      { id: 'ear_side', label: 'Ear side' },
      { id: 'frequency', label: 'frequency' },
      { id: 'level', label: 'stimulus level' },
      { id: 'present', label: 'presence' },
    ])
    expect(reflexes.rows).toHaveLength(3)
    expect(reflexes.rows[0]).toEqual([
      { kind: 'text', text: 'Left' },
      { kind: 'text', text: '1000' },
      { kind: 'level', text: '90', unit: { kind: 'missing' } },
      { kind: 'text', text: 'Yes' },
    ])
    expect(reflexes.rows[1]?.slice(0, 3)).toEqual([
      { kind: 'text', text: 'Left' },
      { kind: 'text', text: '2000' },
      { kind: 'text', text: '95' },
    ])
    expect(reflexes.rows[2]?.[0]).toEqual({ kind: 'text', text: 'Right' })
  })

  it('counts the unnamed tympanogram values without showing them', () => {
    const outcome = readable(xml, 16)
    expect(outcome).toMatchObject({ notShown: { unregistered: 1, unparsed: 0 } })
    expect(JSON.stringify(outcome)).not.toMatch(/UNNAMED-MARKER|TestUnnamedValue/)
  })

  it('reads the admittance root aliases the projector reads', () => {
    for (const root of ['HIMSAAdmittanceStandard', 'AdmittanceStandard']) {
      const outcome = readable(
        `<${root}><TympanogramTest><EarSide>Left</EarSide></TympanogramTest></${root}>`,
        15,
      )
      expect(table(outcome, 'tympanometry').rows).toEqual([[{ kind: 'text', text: 'Left' }]])
    }
  })

  it('is not displayed when the root is some other record', () => {
    expect(
      readable('<HIMSAJournalStandard><Journal>x</Journal></HIMSAJournalStandard>', 16),
    ).toEqual({ kind: 'not_displayed', reason: 'no_view_for_record' })
  })
})

describe('hearing instrument selection family (129, 130)', () => {
  const xml = SELECTION_XML

  it('is registered for both selection codes with the official titles', () => {
    expect(NOAH_READABLE_FAMILIES.hearing_instrument_selection?.id).toBe(
      'hearing_instrument_selection',
    )
    expect(readable(xml, 129)).toMatchObject({
      kind: 'view',
      family: 'hearing_instrument_selection',
      title: 'Hearing instrument selection, left ear',
    })
    expect(readable(xml, 130)).toMatchObject({ title: 'Hearing instrument selection, right ear' })
  })

  it('shows the instrument type and serial number, and counts the rest unnamed', () => {
    const outcome = readable(xml, 129)
    if (outcome.kind !== 'view') throw new Error('expected a view')
    expect(outcome.sections).toEqual([
      {
        kind: 'fields',
        title: 'Hearing Instrument Selection',
        rows: [
          { label: 'instrument type', cell: { kind: 'text', text: 'Test instrument type' } },
          { label: 'serial number', cell: { kind: 'text', text: 'TEST-SERIAL-1' } },
        ],
      },
    ])
    expect(outcome.notShown).toEqual({ unregistered: 1, unparsed: 0 })
    expect(JSON.stringify(outcome)).not.toMatch(/UNNAMED-MARKER|TestUnnamedValue/)
  })

  it('is empty when neither registered element is present', () => {
    expect(
      readable(
        '<HearingInstrumentSelection><TestUnnamedValue>x</TestUnnamedValue></HearingInstrumentSelection>',
        129,
      ),
    ).toEqual({ kind: 'not_displayed', reason: 'empty' })
  })
})

describe('hearing instrument fitting family (131, 132)', () => {
  const opaque = OPAQUE
  const xml = FITTING_XML

  it('is registered for both fitting codes with the official titles', () => {
    expect(NOAH_READABLE_FAMILIES.hearing_instrument_fitting.id).toBe('hearing_instrument_fitting')
    expect(readable(xml, 131)).toMatchObject({
      kind: 'view',
      family: 'hearing_instrument_fitting',
      title: 'Hearing instrument fitting, left ear',
    })
    expect(readable(xml, 132)).toMatchObject({ title: 'Hearing instrument fitting, right ear' })
  })

  it('shows the Encrypted notice, then the registered fields, and never the private data', () => {
    const outcome = readable(xml, 131)
    if (outcome.kind !== 'view') throw new Error('expected a view')
    expect(outcome.sections).toEqual([
      { kind: 'notice', notice: 'encrypted_part' },
      {
        kind: 'fields',
        title: 'Hearing Instrument Fitting',
        rows: [
          { label: 'product name', cell: { kind: 'text', text: 'Test product' } },
          { label: 'instrument type', cell: { kind: 'text', text: 'Test instrument type' } },
          { label: 'side', cell: { kind: 'text', text: 'Left' } },
          { label: 'validated by NOAH', cell: { kind: 'text', text: 'Yes' } },
          { label: 'converted from data standard', cell: { kind: 'text', text: 'No' } },
        ],
      },
    ])
    expect(outcome.notShown).toEqual({ unregistered: 1, unparsed: 0 })
    const text = JSON.stringify(outcome)
    expect(text).not.toContain(opaque.slice(0, 12))
    expect(text).not.toMatch(/PrivateFittingData|UNNAMED-MARKER|TestUnnamedGain/)
  })

  it('shows only the notice when the fitting holds nothing registered but private data', () => {
    const outcome = readable(
      `<HearingInstrumentFitting><PrivateFittingData>${opaque}</PrivateFittingData></HearingInstrumentFitting>`,
      132,
    )
    expect(outcome).toMatchObject({
      kind: 'view',
      sections: [{ kind: 'notice', notice: 'encrypted_part' }],
    })
  })
})
