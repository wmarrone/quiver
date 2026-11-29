import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  NOAH_ES_DATA_TYPES,
  NOAH_READABLE_CELL_MAX_CHARS,
  NOAH_READABLE_TABLE_MAX_ROWS,
  noahActionReadableResponseSchema,
  type NoahReadableOutcome,
} from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { isParsedNoahXml, parseNoahXmlToJson } from '../../suno/sunoNoahXmlDecode'
import type {
  NoahReadableFamilyDescriptor,
  NoahReadableFamilySection,
} from '../noahReadableFamilies'
import { NOAH_DATA_TYPE_DECISIONS } from '../noahReadableRegistry'
import { buildNoahRecordForest, expandNoahRecordForest, outlineNoahRecord } from '../noahRecordTree'
import {
  buildNoahFamilyView,
  buildNoahReadableView,
  noahDataTypeDecision,
  noahReadableRegistryOutcome,
  readNoahActionForest,
} from '../noahReadableView'

/** Synthetic descriptor over elements that already have labels. Not a real family. */
const TEST_TABLE: NoahReadableFamilySection = {
  kind: 'table',
  at: [],
  rowName: 'Weber',
  columns: [
    { id: 'ear', names: ['EarSide'] },
    { id: 'level', names: ['StimulusLevel'] },
    { id: 'masking', names: ['MaskingLevel'] },
  ],
}

const TEST_FAMILY: NoahReadableFamilyDescriptor = {
  id: 'admittance',
  roots: ['HIMSAAudiometricStandard'],
  sections: [{ kind: 'fields', at: [], fields: [{ id: 'ear', names: ['EarSide'] }] }, TEST_TABLE],
}

function forestOf(xml: string) {
  const parsed = parseNoahXmlToJson(xml)
  if (!isParsedNoahXml(parsed)) throw new Error('fixture did not parse')
  return buildNoahRecordForest(parsed.document)
}

function view(xml: string, privateSlot = false, family = TEST_FAMILY): NoahReadableOutcome {
  return buildNoahFamilyView(family, { forest: forestOf(xml), title: 'Test title', privateSlot })
}

function sections(outcome: NoahReadableOutcome) {
  if (outcome.kind !== 'view') throw new Error(`expected a view, got ${outcome.reason}`)
  return outcome.sections
}

function wire(outcome: NoahReadableOutcome): string {
  return JSON.stringify(noahActionReadableResponseSchema.parse({ captureSlug: 'capslug', outcome }))
}

function payload(xml: string | null, extra: Record<string, unknown> = {}) {
  return {
    dataTypeCode: 16,
    ...extra,
    ...(xml != null
      ? { data: { legacyData: { base64EncodedData: Buffer.from(xml).toString('base64') } } }
      : {}),
  }
}

function readInput(
  rawPayload: unknown,
  parseRejections?: Parameters<typeof readNoahActionForest>[0]['parseRejections'],
) {
  return {
    captureSlug: 'capslug',
    rawPayload,
    sessionId: null,
    dataType: 16,
    omittedField: false,
    ...(parseRejections != null ? { parseRejections } : {}),
  }
}

describe('noahReadableRegistryOutcome', () => {
  it('points the audiogram and real-ear codes at their existing surfaces', () => {
    expect(noahReadableRegistryOutcome(1)).toEqual({
      kind: 'view',
      family: 'existing_surface',
      title: 'Audiogram',
      sections: [{ kind: 'pointer', surface: 'audiogram' }],
      notShown: { unregistered: 0, unparsed: 0 },
    })
    for (const code of [3, 4]) {
      expect(sections(noahReadableRegistryOutcome(code))).toEqual([
        { kind: 'pointer', surface: 'real_ear' },
      ])
    }
  })

  it('does not display any code the registry has not given a view', () => {
    for (const code of NOAH_ES_DATA_TYPES) {
      if (NOAH_DATA_TYPE_DECISIONS[code].kind !== 'not_displayed') continue
      expect(noahReadableRegistryOutcome(code)).toEqual({
        kind: 'not_displayed',
        reason: 'no_view_for_record',
      })
    }
  })

  it('fails closed for a missing or unrequested data type', () => {
    expect(noahDataTypeDecision(null)).toBeNull()
    expect(noahDataTypeDecision(2)).toBeNull()
    expect(noahDataTypeDecision(9999)).toBeNull()
    for (const code of [null, 2]) {
      expect(noahReadableRegistryOutcome(code)).toEqual({
        kind: 'not_displayed',
        reason: 'no_view_for_record',
      })
    }
  })
})

describe('buildNoahFamilyView', () => {
  it('renders fields and a table from the registered elements, with the type title', () => {
    const outcome = view(
      '<HIMSAAudiometricStandard><EarSide>Left</EarSide>' +
        '<Weber><EarSide>Right</EarSide><StimulusLevel>40</StimulusLevel><MaskingLevel>55</MaskingLevel></Weber>' +
        '</HIMSAAudiometricStandard>',
    )
    expect(outcome).toMatchObject({ kind: 'view', family: 'admittance', title: 'Test title' })
    expect(sections(outcome)).toEqual([
      {
        kind: 'fields',
        title: 'Audiogram',
        rows: [{ label: 'Ear side', cell: { kind: 'text', text: 'Left' } }],
      },
      {
        kind: 'table',
        title: 'Weber',
        columns: [
          { id: 'ear', label: 'Ear side' },
          { id: 'level', label: 'Stimulus level' },
          { id: 'masking', label: 'Masking' },
        ],
        rows: [
          [
            { kind: 'text', text: 'Right' },
            { kind: 'level', text: '40', unit: { kind: 'missing' } },
            { kind: 'level', text: '55', unit: { kind: 'missing' } },
          ],
        ],
      },
    ])
  })

  it('reads a row that occurs once the same as one that repeats', () => {
    const once = view(
      '<HIMSAAudiometricStandard><Weber><EarSide>Left</EarSide></Weber></HIMSAAudiometricStandard>',
    )
    const twice = view(
      '<HIMSAAudiometricStandard><Weber><EarSide>Left</EarSide></Weber>' +
        '<Weber><EarSide>Right</EarSide></Weber></HIMSAAudiometricStandard>',
    )
    const rowsOf = (outcome: NoahReadableOutcome) =>
      sections(outcome).flatMap((section) => (section.kind === 'table' ? section.rows : []))
    expect(rowsOf(once)).toEqual([
      [{ kind: 'text', text: 'Left' }, { kind: 'empty' }, { kind: 'empty' }],
    ])
    expect(rowsOf(twice).map((row) => row[0])).toEqual([
      { kind: 'text', text: 'Left' },
      { kind: 'text', text: 'Right' },
    ])
  })

  it('shows units as the record tree does: recorded, missing or unrecognized', () => {
    const levelOf = (weighting: string | null) => {
      const xml =
        '<HIMSAAudiometricStandard><Weber>' +
        (weighting != null ? `<StimulusdBWeighting>${weighting}</StimulusdBWeighting>` : '') +
        '<StimulusLevel>30</StimulusLevel></Weber></HIMSAAudiometricStandard>'
      const table = sections(view(xml)).find((section) => section.kind === 'table')
      return table?.kind === 'table' ? table.rows[0]?.[1] : null
    }
    expect(levelOf('HL')).toEqual({
      kind: 'level',
      text: '30',
      unit: { kind: 'recorded', text: 'HL' },
    })
    expect(levelOf(null)).toEqual({ kind: 'level', text: '30', unit: { kind: 'missing' } })
    expect(levelOf('TestWeighting')).toEqual({
      kind: 'level',
      text: '30',
      unit: { kind: 'unrecognized', text: 'TestWeighting' },
    })
  })

  it('counts an unregistered element without naming it or sending its value', () => {
    const outcome = view(
      '<HIMSAAudiometricStandard><EarSide>Left</EarSide>' +
        '<TestUnregisteredName>UNREGISTERED-MARKER</TestUnregisteredName></HIMSAAudiometricStandard>',
    )
    expect(outcome).toMatchObject({ notShown: { unregistered: 1, unparsed: 0 } })
    expect(wire(outcome)).not.toMatch(/TestUnregisteredName|UNREGISTERED-MARKER/)
  })

  it('skips and counts a registered element with the wrong shape or markup text', () => {
    const outcome = view(
      '<HIMSAAudiometricStandard><EarSide><Nested>SHAPE-MARKER</Nested></EarSide>' +
        '<Weber><EarSide>&lt;b&gt;MARKUP-MARKER&lt;/b&gt;</EarSide><StimulusLevel>20</StimulusLevel></Weber>' +
        '</HIMSAAudiometricStandard>',
    )
    expect(outcome).toMatchObject({ notShown: { unregistered: 0, unparsed: 2 } })
    const text = wire(outcome)
    expect(text).not.toContain('SHAPE-MARKER')
    expect(text).not.toContain('MARKUP-MARKER')
    expect(text).not.toContain('Nested')
  })

  it('turns an encrypted part or a private slot into one notice with no body of its own', () => {
    const opaque = 'QUJD'.repeat(40)
    const inRoot = view(
      `<HIMSAAudiometricStandard><EarSide>Left</EarSide><PrivateFittingData>${opaque}</PrivateFittingData></HIMSAAudiometricStandard>`,
    )
    expect(sections(inRoot)[0]).toEqual({ kind: 'notice', notice: 'encrypted_part' })
    expect(sections(inRoot).filter((section) => section.kind === 'notice')).toHaveLength(1)
    expect(wire(inRoot)).not.toMatch(new RegExp(`${opaque.slice(0, 12)}|PrivateFittingData`))
    expect(inRoot).toMatchObject({ notShown: { unregistered: 0 } })

    const slotOnly = view(
      '<HIMSAAudiometricStandard><TestUnregisteredName>x</TestUnregisteredName></HIMSAAudiometricStandard>',
      true,
    )
    expect(sections(slotOnly)).toEqual([{ kind: 'notice', notice: 'encrypted_part' }])
  })

  it('never sends a hidden identity element and does not count it', () => {
    const outcome = view(
      '<HIMSAAudiometricStandard><EarSide>Left</EarSide><Ssnumber>IDENTITY-MARKER</Ssnumber></HIMSAAudiometricStandard>',
    )
    expect(outcome).toMatchObject({ notShown: { unregistered: 0, unparsed: 0 } })
    expect(wire(outcome)).not.toMatch(/IDENTITY-MARKER|Ssnumber/)
  })

  it('caps table rows and says how many the record held', () => {
    const rows = Array.from(
      { length: NOAH_READABLE_TABLE_MAX_ROWS + 10 },
      (_, index) => `<Weber><StimulusLevel>${index}</StimulusLevel></Weber>`,
    ).join('')
    const table = sections(
      view(`<HIMSAAudiometricStandard>${rows}</HIMSAAudiometricStandard>`),
    ).find((section) => section.kind === 'table')
    expect(table?.kind === 'table' ? table.rows : []).toHaveLength(NOAH_READABLE_TABLE_MAX_ROWS)
    expect(table?.kind === 'table' ? table.truncated : null).toEqual({
      shown: NOAH_READABLE_TABLE_MAX_ROWS,
      total: NOAH_READABLE_TABLE_MAX_ROWS + 10,
    })

    const small: NoahReadableFamilyDescriptor = {
      ...TEST_FAMILY,
      sections: [{ ...TEST_TABLE, maxRows: 2 }],
    }
    const capped = sections(
      view(`<HIMSAAudiometricStandard>${rows}</HIMSAAudiometricStandard>`, false, small),
    )[0]
    expect(capped?.kind === 'table' ? capped.truncated : null).toEqual({
      shown: 2,
      total: NOAH_READABLE_TABLE_MAX_ROWS + 10,
    })
  })

  it('shortens a long cell and marks it shortened', () => {
    const long = 'Test note. '.repeat(40).trim()
    const fields = sections(
      view(`<HIMSAAudiometricStandard><EarSide>${long}</EarSide></HIMSAAudiometricStandard>`),
    )[0]
    expect(fields?.kind === 'fields' ? fields.rows[0]?.cell : null).toEqual({
      kind: 'text',
      text: long.slice(0, NOAH_READABLE_CELL_MAX_CHARS),
      shortened: true,
    })
  })

  it('does not display an unknown root, or a root with nothing registered present', () => {
    expect(view('<TestUnknownRoot><EarSide>Left</EarSide></TestUnknownRoot>')).toEqual({
      kind: 'not_displayed',
      reason: 'no_view_for_record',
    })
    expect(
      view(
        '<HIMSAAudiometricStandard><TestUnregisteredName>x</TestUnregisteredName></HIMSAAudiometricStandard>',
      ),
    ).toEqual({ kind: 'not_displayed', reason: 'empty' })
  })

  it('produces an identical family view with and without a collapsible parent/child pair', () => {
    // Collapsible pair: HIMSAJournalStandard + Journal both map to "Journal entry".
    // Without the pair: HIMSAJournalStandard holds a non-collapsible child directly.
    const withCollapsible = forestOf(
      '<HIMSAAudiometricStandard><EarSide>Left</EarSide>' +
        '<HIMSAJournalStandard><Journal>note</Journal></HIMSAJournalStandard>' +
        '</HIMSAAudiometricStandard>',
    )
    const withoutCollapsible = forestOf(
      '<HIMSAAudiometricStandard><EarSide>Left</EarSide>' +
        '<HIMSAJournalStandard><UnmappedChild>note</UnmappedChild></HIMSAJournalStandard>' +
        '</HIMSAAudiometricStandard>',
    )
    // Projecting for outline/expand collapses the pair on the outline only, never on the forest.
    expect(outlineNoahRecord(withCollapsible, false)).toHaveLength(1)
    expect(expandNoahRecordForest(withCollapsible, { i: [0], from: 0 }).nodes).toHaveLength(2)

    const outcomeWith = buildNoahFamilyView(TEST_FAMILY, {
      forest: withCollapsible,
      title: 'Test title',
      privateSlot: false,
    })
    const outcomeWithout = buildNoahFamilyView(TEST_FAMILY, {
      forest: withoutCollapsible,
      title: 'Test title',
      privateSlot: false,
    })
    expect(outcomeWith).toEqual(outcomeWithout)

    // A descriptor that explicitly walks through a collapsible parent/child pair still reads
    // the nested element because collapse does not happen in buildNoahRecordForest.
    const journalFamily: NoahReadableFamilyDescriptor = {
      id: 'admittance',
      roots: ['HIMSAJournalStandard'],
      sections: [{ kind: 'fields', at: ['Journal'], fields: [{ id: 'ear', names: ['EarSide'] }] }],
    }
    const journalForest = forestOf(
      '<HIMSAJournalStandard><Journal><EarSide>Left</EarSide></Journal></HIMSAJournalStandard>',
    )
    expect(outlineNoahRecord(journalForest, false).map((node) => node.label)).toEqual([
      'Journal entry',
    ])
    expect(
      buildNoahFamilyView(journalFamily, {
        forest: journalForest,
        title: 'Test title',
        privateSlot: false,
      }),
    ).toEqual({
      kind: 'view',
      family: 'admittance',
      title: 'Test title',
      sections: [
        {
          kind: 'fields',
          title: 'Journal entry',
          rows: [{ label: 'Ear side', cell: { kind: 'text', text: 'Left' } }],
        },
      ],
      notShown: { unregistered: 0, unparsed: 0 },
    })
  })
})

describe('buildNoahReadableView', () => {
  it('uses the registry outcome for codes without a family', () => {
    const forest = forestOf(
      '<HIMSAAudiometricStandard><EarSide>Left</EarSide></HIMSAAudiometricStandard>',
    )
    expect(buildNoahReadableView({ forest, dataType: 1, privateSlot: false })).toEqual(
      noahReadableRegistryOutcome(1),
    )
    expect(buildNoahReadableView({ forest, dataType: 256, privateSlot: false })).toEqual({
      kind: 'not_displayed',
      reason: 'no_view_for_record',
    })
  })
})

describe('readNoahActionForest', () => {
  it('reads the public body through the record tree classifier', () => {
    const read = readNoahActionForest(
      readInput(
        payload('<HIMSAAudiometricStandard><EarSide>Left</EarSide></HIMSAAudiometricStandard>'),
      ),
    )
    expect(read.kind).toBe('forest')
    if (read.kind !== 'forest') return
    expect(read.privateSlot).toBe(false)
    expect(read.forest.map((node) => node.recordedName)).toEqual(['HIMSAAudiometricStandard'])
  })

  it('reports a private slot beside the public body', () => {
    const read = readNoahActionForest(
      readInput(payload('<HIMSAAudiometricStandard /> ', { privateBlob: 'SLOT-MARKER' })),
    )
    expect(read).toMatchObject({ kind: 'forest', privateSlot: true })
    expect(JSON.stringify(read)).not.toContain('SLOT-MARKER')
  })

  it('fails closed with a reason and no content', () => {
    expect(readNoahActionForest(readInput(payload(null, { privateBlob: 'SLOT-MARKER' })))).toEqual({
      kind: 'not_displayed',
      reason: 'encrypted_only',
    })
    expect(readNoahActionForest(readInput(payload(null)))).toEqual({
      kind: 'not_displayed',
      reason: 'unparsed',
    })
    expect(
      readNoahActionForest(
        readInput(payload('<Root>x</Root>'), [
          { status: 'parse_rejected', reason: 'over_parse_cap', byteSize: 10 },
        ]),
      ),
    ).toEqual({ kind: 'not_displayed', reason: 'parse_rejected' })
    expect(readNoahActionForest(readInput(payload('<!DOCTYPE x><Root>x</Root>')))).toEqual({
      kind: 'not_displayed',
      reason: 'parse_rejected',
    })
  })
})

describe('one classifier', () => {
  const dir = join(__dirname, '..')
  const builderFiles = ['noahReadableView.ts', 'noahReadableFamilies.ts']

  it('the readable builder has no key list or logging of its own', () => {
    for (const file of builderFiles) {
      const source = readFileSync(join(dir, file), 'utf8')
      expect(source).not.toMatch(/console\./)
      expect(source.toLowerCase()).not.toMatch(
        /'(ssnumber|photo|ssn|nationalid|privateblob|privatefittingdata)'/,
      )
      expect(source).not.toMatch(/HIDDEN_IDENTITY|classify\(/)
    }
    expect(readFileSync(join(dir, 'noahReadableView.ts'), 'utf8')).toContain(
      "from './noahRecordTree'",
    )
  })
})
