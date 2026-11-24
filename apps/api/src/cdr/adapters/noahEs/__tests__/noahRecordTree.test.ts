import { readFileSync } from 'node:fs'
import path from 'node:path'
import { noahRecordTreeNodeSchema } from '@quiver/types'
import { describe, expect, it, vi } from 'vitest'
import {
  buildNoahEsActionDisplay,
  expandNoahRecordTree,
  MAX_BYTES,
  MAX_DEPTH,
  MAX_LEAVES,
} from '../noahEsActionDisplay'
import {
  buildNoahRecordForest,
  encodeNoahRecordCursor,
  expandNoahRecordForest,
  outlineNoahRecord,
} from '../noahRecordTree'
import { NOAH_RECORD_TREE_LABELS } from '../noahRecordTreeLabels'

const repoRoot = path.resolve(__dirname, '../../../../../../../')

function action(xml: string, extra: Record<string, unknown> = {}) {
  return {
    captureSlug: 'capslug',
    rawPayload: {
      dataTypeCode: 1,
      description: 'Audiogram',
      ...extra,
      data: { legacyData: { base64EncodedData: Buffer.from(xml, 'utf8').toString('base64') } },
    },
    sessionId: null,
    dataType: null,
    omittedField: false,
  }
}

function open(input: ReturnType<typeof action>, cursor?: string) {
  return expandNoahRecordTree({ ...input, cursor })
}

function parseRecordStructureLabelTable(markdown: string): Record<string, string> {
  const heading = '### 4.2 Record structure labels'
  const start = markdown.indexOf(heading)
  expect(start, 'missing §4.2 heading in docs/noah-clinical-measures.md').toBeGreaterThanOrEqual(0)
  const rest = markdown.slice(start + heading.length)
  const nextHeading = rest.search(/\r?\n#{2,3} /)
  const section = nextHeading >= 0 ? rest.slice(0, nextHeading) : rest
  const rows = section
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('|') && line.endsWith('|'))
  // Drop header row and separator row.
  expect(rows.length).toBeGreaterThan(2)
  const pairs: Record<string, string> = {}
  for (const row of rows.slice(2)) {
    const cells = row
      .slice(1, -1)
      .split('|')
      .map((cell) => cell.trim())
    expect(cells, row).toHaveLength(2)
    const [elementCell, label] = cells
    const names = [...elementCell!.matchAll(/`([^`]+)`/g)].map((match) => match[1]!)
    expect(names.length, row).toBeGreaterThan(0)
    for (const name of names) {
      expect(pairs[name], `duplicate §4.2 entry for ${name}`).toBeUndefined()
      pairs[name] = label!
    }
  }
  return pairs
}

const KNOWN_LABEL_ACRONYMS = new Set(['UCL', 'MCL', 'NOAH'])

describe('noah record tree', () => {
  it('builds an outline for every stored action from the public legacy XML', () => {
    const samples = [
      '<HIMSAAudiometricStandard><ToneThresholdAudiogram><EarSide>Left</EarSide></ToneThresholdAudiogram></HIMSAAudiometricStandard>',
      '<HIMSARemStandard><RealEarAidedResponse><Point>1</Point></RealEarAidedResponse></HIMSARemStandard>',
      '<AcousticImpedanceCompleteMeasurement><TympanogramTest><Peak>1</Peak></TympanogramTest></AcousticImpedanceCompleteMeasurement>',
      '<Journal>kept</Journal>',
      '<HearingInstrumentFitting><Gain>3</Gain></HearingInstrumentFitting>',
      '<CustomRoot><Note>still-here</Note></CustomRoot>',
    ]
    for (const xml of samples) {
      const result = buildNoahEsActionDisplay(action(xml))
      expect(result.presentation).toBe('public')
      expect(result.outline?.length).toBeGreaterThan(0)
      expect(JSON.stringify(result.outline)).not.toContain('still-here')
      expect(JSON.stringify(result.outline)).not.toContain('kept')
    }
    const custom = buildNoahEsActionDisplay(
      action('<CustomRoot><Note>still-here</Note></CustomRoot>'),
    )
    const page = open(
      action('<CustomRoot><Note>still-here</Note></CustomRoot>'),
      custom.outline?.[0]?.cursor,
    )
    expect(page.ok).toBe(true)
    if (!page.ok) return
    expect(JSON.stringify(page.body)).toContain('still-here')
  })

  it('matches the §4.2 Record structure labels table exactly in both directions and uses sentence case', () => {
    const doc = readFileSync(path.join(repoRoot, 'docs/noah-clinical-measures.md'), 'utf8')
    const docLabels = parseRecordStructureLabelTable(doc)
    expect(docLabels).toEqual(NOAH_RECORD_TREE_LABELS)
    expect(Object.keys(docLabels).sort()).toEqual(Object.keys(NOAH_RECORD_TREE_LABELS).sort())

    for (const [element, phrase] of Object.entries(NOAH_RECORD_TREE_LABELS)) {
      const words = phrase.split(' ')
      expect(words.length, element).toBeGreaterThan(0)
      const [first, ...rest] = words
      expect(
        KNOWN_LABEL_ACRONYMS.has(first!) || /^[A-Z][a-z0-9-]*$/.test(first!),
        `${element}: "${phrase}" must start with a sentence-case word`,
      ).toBe(true)
      for (const word of rest) {
        expect(
          KNOWN_LABEL_ACRONYMS.has(word) || /^[a-z][a-z0-9-]*$/.test(word),
          `${element}: "${phrase}" contains unexpected title-case word "${word}"`,
        ).toBe(true)
      }
    }

    const input = action(
      '<Root><UnmappedNote>hello</UnmappedNote><Weber><WeberValue>Left</WeberValue></Weber></Root>',
    )
    const result = buildNoahEsActionDisplay(input)
    const page = open(input, result.outline?.[0]?.cursor)
    expect(page.ok).toBe(true)
    if (!page.ok) return
    const json = JSON.stringify(page.body)
    expect(json).not.toContain('Unknown')
    expect(json).toContain('UnmappedNote')
    expect(json).toContain('hello')
    expect(json).toContain('Weber')
  })

  it('maps the AC 18 reviewed element names and collapses repeated parent/child labels', () => {
    const input = action(
      '<HIMSAAudiometricStandard Version="500">' +
        '<ToneThresholdAudiogram>' +
        '<AudMeasurementConditions><StimulusSignalOutput>AirConductorLeft</StimulusSignalOutput><StimulusdBWeighting>HL</StimulusdBWeighting></AudMeasurementConditions>' +
        '<TonePoints><StimulusFrequency>1000</StimulusFrequency><StimulusLevel>40</StimulusLevel><TonePointStatus>Normal</TonePointStatus></TonePoints>' +
        '</ToneThresholdAudiogram>' +
        '<Weber><WeberPoint><EarSide>Left</EarSide></WeberPoint></Weber>' +
        '<ClinicNote>Synthetic note</ClinicNote>' +
        '</HIMSAAudiometricStandard>',
    )
    const display = buildNoahEsActionDisplay(input)
    expect(display.outline).toHaveLength(1)
    expect(display.outline?.[0]?.label).toBe('Audiogram')

    const rootPage = open(input, display.outline?.[0]?.cursor)
    expect(rootPage.ok).toBe(true)
    if (!rootPage.ok) return
    expect(rootPage.body.nodes.map((node) => node.label)).toEqual([
      'Pure-tone thresholds',
      'Weber',
      'Clinic note',
      'Format version',
    ])
    const versionNode = rootPage.body.nodes.find((node) => node.recordedName === '@Version')
    expect(versionNode?.value).toBe('500')

    const toneNode = rootPage.body.nodes.find(
      (node) => node.recordedName === 'ToneThresholdAudiogram',
    )
    const tonePage = open(input, toneNode?.cursor)
    expect(tonePage.ok).toBe(true)
    if (!tonePage.ok) return
    // No nested duplicate "Pure-tone thresholds" under "Pure-tone thresholds".
    expect(tonePage.body.nodes.map((node) => node.label)).toEqual([
      'Measurement conditions',
      'Tone point',
    ])

    const condPage = open(input, tonePage.body.nodes[0]?.cursor)
    expect(condPage.ok).toBe(true)
    if (!condPage.ok) return
    expect(condPage.body.nodes.map((node) => node.label)).toEqual(['Transducer', 'Level unit'])

    const pointPage = open(input, tonePage.body.nodes[1]?.cursor)
    expect(pointPage.ok).toBe(true)
    if (!pointPage.ok) return
    // No nested duplicate "Tone point" under "Tone point".
    expect(pointPage.body.nodes.map((node) => node.label)).toEqual([
      'Frequency',
      'Stimulus level',
      'Response',
    ])

    const weberNode = rootPage.body.nodes.find((node) => node.recordedName === 'Weber')
    const weberPage = open(input, weberNode?.cursor)
    expect(weberPage.ok).toBe(true)
    if (!weberPage.ok) return
    expect(weberPage.body.nodes.map((node) => node.label)).toEqual(['Weber point'])

    // Single-child parent+child with the same mapped label also collapse to one node.
    const journalInput = action(
      '<HIMSAJournalStandard><Journal><Entry>kept-note</Entry></Journal></HIMSAJournalStandard>',
    )
    const journalDisplay = buildNoahEsActionDisplay(journalInput)
    expect(journalDisplay.outline?.map((node) => node.label)).toEqual(['Journal entry'])
    const journalPage = open(journalInput, journalDisplay.outline?.[0]?.cursor)
    expect(journalPage.ok).toBe(true)
    if (!journalPage.ok) return
    expect(journalPage.body.nodes.map((node) => node.recordedName)).toEqual(['Entry'])
    expect(journalPage.body.nodes[0]?.value).toBe('kept-note')

    // The underlying forest stays a faithful uncollapsed parse even after outline/expand projection.
    const rawForest = buildNoahRecordForest({
      HIMSAJournalStandard: { Journal: { Entry: 'kept-note' } },
    })
    expect(rawForest[0]?.recordedName).toBe('HIMSAJournalStandard')
    expect(rawForest[0]?.children[0]?.recordedName).toBe('Journal')
    expect(outlineNoahRecord(rawForest, false).map((node) => node.label)).toEqual(['Journal entry'])
    expect(expandNoahRecordForest(rawForest, { i: [0], from: 0 }).nodes[0]?.recordedName).toBe(
      'Entry',
    )
    expect(rawForest[0]?.children[0]?.recordedName).toBe('Journal')
  })

  it('recomputes depth after collapsing a parent/child pair so depth 8 stays reachable', () => {
    // Raw XML depth is 9, but HIMSAJournalStandard + Journal collapse into visible depth 1,
    // placing N8 at visible depth 8 (= MAX_DEPTH), which must remain reachable.
    const reachableInput = action(
      '<HIMSAJournalStandard><Journal><N2><N3><N4><N5><N6><N7><N8>VISIBLE-AT-8</N8></N7></N6></N5></N4></N3></N2></Journal></HIMSAJournalStandard>',
    )
    let cursor = buildNoahEsActionDisplay(reachableInput).outline?.[0]?.cursor
    let reachedLeaf = false
    for (let step = 0; step < MAX_DEPTH + 2 && cursor != null; step += 1) {
      const page = open(reachableInput, cursor)
      expect(page.ok).toBe(true)
      if (!page.ok) return
      expect(page.body.cutoff).toBeUndefined()
      if (page.body.nodes.some((node) => node.value === 'VISIBLE-AT-8')) {
        reachedLeaf = true
        break
      }
      cursor = page.body.nodes.find((node) => node.cursor != null)?.cursor
    }
    expect(reachedLeaf).toBe(true)

    // One level deeper puts N9 at visible depth 9 (> MAX_DEPTH), which must hit depth_limit at N8.
    const blockedInput = action(
      '<HIMSAJournalStandard><Journal><N2><N3><N4><N5><N6><N7><N8><N9>BLOCKED-AT-9</N9></N8></N7></N6></N5></N4></N3></N2></Journal></HIMSAJournalStandard>',
    )
    let blockedCursor = buildNoahEsActionDisplay(blockedInput).outline?.[0]?.cursor
    let sawCutoff = false
    let steps = 0
    for (; steps < MAX_DEPTH + 2 && blockedCursor != null; steps += 1) {
      const page = open(blockedInput, blockedCursor)
      expect(page.ok).toBe(true)
      if (!page.ok) return
      expect(JSON.stringify(page.body)).not.toContain('BLOCKED-AT-9')
      const blocked = page.body.nodes.find((node) => node.cutoff?.reason === 'depth_limit')
      if (blocked != null) {
        expect(blocked.recordedName).toBe('N8')
        expect(blocked.expandable).not.toBe(true)
        sawCutoff = true
        break
      }
      blockedCursor = page.body.nodes.find((node) => node.cursor != null)?.cursor
    }
    expect(sawCutoff).toBe(true)
    expect(steps).toBe(MAX_DEPTH - 2)
  })

  it('keeps sibling order and does not promote or demote a node', () => {
    const input = action('<Root><B>2</B><A>1</A><C><D>3</D></C></Root>')
    const result = buildNoahEsActionDisplay(input)
    const page = open(input, result.outline?.[0]?.cursor)
    expect(page.ok).toBe(true)
    if (!page.ok) return
    expect(page.body.nodes.map((node) => node.recordedName)).toEqual(['B', 'A', 'C'])
    expect(page.body.nodes.some((node) => node.recordedName === 'D')).toBe(false)
    const nested = open(input, page.body.nodes[2]?.cursor)
    expect(nested.ok).toBe(true)
    if (!nested.ok) return
    expect(nested.body.nodes.map((node) => node.recordedName)).toEqual(['D'])
    expect(nested.body.nodes[0]?.value).toBe(3)
  })

  it('shows Unit missing and Unit unrecognized without changing the recorded number', () => {
    const missing = action('<Root><StimulusLevel>40</StimulusLevel></Root>')
    const missingPage = open(missing, buildNoahEsActionDisplay(missing).outline?.[0]?.cursor)
    expect(missingPage.ok).toBe(true)
    if (!missingPage.ok) return
    expect(missingPage.body.nodes[0]?.value).toBe(40)
    expect(missingPage.body.nodes[0]?.unit).toEqual({ kind: 'missing' })

    const recorded = action(
      '<Section><StimulusdBWeighting>SPL</StimulusdBWeighting><StimulusLevel>50</StimulusLevel></Section>',
    )
    const recordedPage = open(recorded, buildNoahEsActionDisplay(recorded).outline?.[0]?.cursor)
    expect(recordedPage.ok).toBe(true)
    if (!recordedPage.ok) return
    const spl = recordedPage.body.nodes.find((node) => node.recordedName === 'StimulusLevel')
    expect(spl?.value).toBe(50)
    expect(spl?.unit).toEqual({ kind: 'recorded', text: 'SPL' })

    const other = action(
      '<Other><StimulusdBWeighting>foo</StimulusdBWeighting><StimulusLevel>60</StimulusLevel></Other>',
    )
    const otherPage = open(other, buildNoahEsActionDisplay(other).outline?.[0]?.cursor)
    expect(otherPage.ok).toBe(true)
    if (!otherPage.ok) return
    const foo = otherPage.body.nodes.find((node) => node.recordedName === 'StimulusLevel')
    expect(foo?.value).toBe(60)
    expect(foo?.unit).toEqual({ kind: 'unrecognized', text: 'foo' })
    expect(JSON.stringify(missingPage.body)).not.toContain('HL')

    const nested = action(
      '<ToneThresholdAudiogram><AudMeasurementConditions><StimulusdBWeighting>SPL</StimulusdBWeighting></AudMeasurementConditions><TonePoints><StimulusLevel>40</StimulusLevel></TonePoints></ToneThresholdAudiogram>',
    )
    const pending = [buildNoahEsActionDisplay(nested).outline?.[0]?.cursor].filter(
      (cursor): cursor is string => cursor != null,
    )
    const seen = new Set<string>()
    let nestedLevel:
      | { value?: string | number | boolean | null; unit?: { kind: string; text?: string } }
      | undefined
    while (pending.length > 0) {
      const cursor = pending.shift()
      if (cursor == null || seen.has(cursor)) continue
      seen.add(cursor)
      const page = open(nested, cursor)
      expect(page.ok).toBe(true)
      if (!page.ok) return
      for (const node of page.body.nodes) {
        if (node.recordedName === 'StimulusLevel') nestedLevel = node
        if (node.cursor != null) pending.push(node.cursor)
      }
    }
    expect(nestedLevel?.value).toBe(40)
    expect(nestedLevel?.unit).toEqual({ kind: 'recorded', text: 'SPL' })
  })

  it('marks an unmapped node without Unknown and never takes the label from a value', () => {
    const input = action('<Root><UnmappedNote>Friendly Value Text</UnmappedNote></Root>')
    const page = open(input, buildNoahEsActionDisplay(input).outline?.[0]?.cursor)
    expect(page.ok).toBe(true)
    if (!page.ok) return
    expect(page.body.nodes[0]?.unknown).toBe(true)
    expect(page.body.nodes[0]?.label).toBe('UnmappedNote')
    expect(page.body.nodes[0]?.label).not.toBe('Unknown')
    expect(page.body.nodes[0]?.label).not.toBe('Friendly Value Text')
    expect(page.body.nodes[0]?.recordedName).toBe('UnmappedNote')
  })

  it('labels an unparsed node and keeps it', () => {
    const input = action('<Root><Odd>not &lt; parsed</Odd></Root>')
    const page = open(input, buildNoahEsActionDisplay(input).outline?.[0]?.cursor)
    expect(page.ok).toBe(true)
    if (!page.ok) return
    expect(page.body.nodes[0]?.unparsed).toBe(true)
    expect(page.body.nodes[0]?.label).toBe('Unparsed')
    expect(page.body.nodes[0]?.recordedName).toBe('Odd')
    expect(page.body.nodes[0]?.value).toBe('not &lt; parsed')
  })

  it('shows a parse rejection stub with its reason', () => {
    const overCap = buildNoahEsActionDisplay(
      action('A'.repeat(Math.ceil(((1_048_576 + 16) * 4) / 3))),
    )
    expect(overCap.presentation).toBe('stub')
    expect(overCap.parseRejections?.[0]?.reason).toBe('over_display_cap')
    const overBudget = buildNoahEsActionDisplay({
      ...action('<Journal>kept</Journal>'),
      reviewBudget: { remainingBytes: 1 },
    })
    expect(overBudget.parseRejections?.[0]?.reason).toBe('over_review_budget')
    expect(JSON.stringify(overBudget)).not.toContain('kept')
  })

  it('omits a national-identifier key with no label', () => {
    const marker = 'NATIONAL-ID-MARKER'
    const input = action(`<Root><Ssnumber>${marker}</Ssnumber><Keep>safe</Keep></Root>`)
    const page = open(input, buildNoahEsActionDisplay(input).outline?.[0]?.cursor)
    expect(page.ok).toBe(true)
    if (!page.ok) return
    const json = JSON.stringify(page.body)
    expect(json).not.toContain(marker)
    expect(json).not.toContain('Ssnumber')
    expect(json).toContain('safe')
    expect(
      page.body.nodes.some((node) => node.label === 'Encrypted' && node.recordedName == null),
    ).toBe(false)
  })

  it('omits a photo key with no label', () => {
    const marker = 'PHOTO-MARKER'
    const input = action(`<Root><Photo>${marker}</Photo><Keep>safe</Keep></Root>`)
    const page = open(input, buildNoahEsActionDisplay(input).outline?.[0]?.cursor)
    expect(page.ok).toBe(true)
    if (!page.ok) return
    expect(JSON.stringify(page.body)).not.toContain(marker)
    expect(JSON.stringify(page.body)).not.toContain('Photo')
  })

  it.each([
    ['Ssn', 'ALIAS-TEST-SSN'],
    ['SocialSecurityNumber', 'ALIAS-TEST-SOCIALSECURITYNUMBER'],
    ['NationalId', 'ALIAS-TEST-NATIONALID'],
    ['NationalIdentifier', 'ALIAS-TEST-NATIONALIDENTIFIER'],
    ['PatientPhoto', 'ALIAS-TEST-PATIENTPHOTO'],
    ['Photograph', 'ALIAS-TEST-PHOTOGRAPH'],
    // Mixed-case variant: matching is case-insensitive, so this must also be omitted.
    ['sSn', 'ALIAS-TEST-MIXEDCASE'],
  ])('omits the %s identity alias with no label, placeholder, or Encrypted node', (tag, marker) => {
    const input = action(`<Root><${tag}>${marker}</${tag}><Keep>safe</Keep></Root>`)
    const detail = buildNoahEsActionDisplay(input)
    const outlineJson = JSON.stringify(detail)
    expect(outlineJson).not.toContain(marker)
    expect(outlineJson).not.toContain(tag)
    expect(outlineJson).not.toContain('Encrypted')
    const page = open(input, detail.outline?.[0]?.cursor)
    expect(page.ok).toBe(true)
    if (!page.ok) return
    const json = JSON.stringify(page.body)
    expect(json).not.toContain(marker)
    expect(json).not.toContain(tag)
    expect(json).not.toContain('Encrypted')
    expect(page.body.nodes.some((node) => node.encrypted === true)).toBe(false)
    expect(json).toContain('safe')
  })

  it('omits a long opaque identity value without labeling it Encrypted', () => {
    const marker = 'A'.repeat(80)
    const input = action(`<Root><Ssnumber>${marker}</Ssnumber><Keep>safe</Keep></Root>`)
    const page = open(input, buildNoahEsActionDisplay(input).outline?.[0]?.cursor)
    expect(page.ok).toBe(true)
    if (!page.ok) return
    const json = JSON.stringify(page.body)
    expect(json).not.toContain(marker)
    expect(json).not.toContain('Encrypted')
  })

  it('labels the action private slot Encrypted with no body', () => {
    const marker = 'SLOT-MARKER'
    const input = action('<Journal>note</Journal>', { privateBlob: marker })
    const result = buildNoahEsActionDisplay(input)
    const json = JSON.stringify(result)
    expect(json).toContain('Encrypted')
    expect(json).not.toContain(marker)
    expect(json).not.toContain('privateBlob')
    expect(result.outline?.[0]?.encrypted).toBe(true)
    expect(result.outline?.[0]?.value).toBeUndefined()
  })

  it('prepends the Encrypted private-slot node on a root expand of an over_review_budget action', () => {
    const slot = 'SLOT-MARKER-ROOT-EXPAND'
    const xml = '<Journal><Keep>safe</Keep></Journal>'
    const budgeted = {
      ...action(xml, { privateBlob: slot }),
      reviewBudget: { remainingBytes: 1 },
    }
    const detail = buildNoahEsActionDisplay(budgeted)
    expect(detail.presentation).toBe('stub')
    expect(detail.parseRejections?.[0]?.reason).toBe('over_review_budget')
    expect(detail.expandable).toBe(true)
    const outline = buildNoahEsActionDisplay(action(xml, { privateBlob: slot })).outline
    expect(outline?.[0]).toEqual({ label: 'Encrypted', encrypted: true, expandable: false })
    const page = open(budgeted)
    expect(page.ok).toBe(true)
    if (!page.ok) return
    expect(page.body.nodes[0]).toEqual(outline?.[0])
    expect(page.body.nodes[0]).not.toHaveProperty('value')
    expect(page.body.nodes[0]).not.toHaveProperty('unit')
    expect(page.body.nodes[0]).not.toHaveProperty('length')
    expect(page.body.nodes[0]).not.toHaveProperty('prefix')
    const json = JSON.stringify(page.body)
    expect(json).toContain('Encrypted')
    expect(json).not.toContain(slot)
    expect(json).not.toContain('privateBlob')
  })

  it('labels PrivateFittingData Encrypted with no body', () => {
    const marker = 'FITTING-ENVELOPE-MARKER'
    const input = action(
      `<HearingInstrumentFitting><PrivateFittingData>${marker}</PrivateFittingData><Gain>3</Gain></HearingInstrumentFitting>`,
    )
    const page = open(input, buildNoahEsActionDisplay(input).outline?.[0]?.cursor)
    expect(page.ok).toBe(true)
    if (!page.ok) return
    const json = JSON.stringify(page.body)
    expect(json).toContain('Encrypted')
    expect(json).not.toContain(marker)
    expect(json).not.toContain('PrivateFittingData')
    expect(page.body.nodes.find((node) => node.encrypted)?.value).toBeUndefined()
  })

  it('labels a long opaque value Encrypted with no body', () => {
    const marker = 'B'.repeat(80)
    const input = action(`<Root><Payload>${marker}</Payload><Keep>safe</Keep></Root>`)
    const page = open(input, buildNoahEsActionDisplay(input).outline?.[0]?.cursor)
    expect(page.ok).toBe(true)
    if (!page.ok) return
    const encrypted = page.body.nodes.find((node) => node.encrypted)
    expect(encrypted?.label).toBe('Encrypted')
    expect(encrypted?.value).toBeUndefined()
    expect(JSON.stringify(page.body)).not.toContain(marker)
    expect(encrypted).not.toHaveProperty('value')
  })

  it('omits a private-named key that is not an envelope', () => {
    const marker = 'PRIVATE-NOTE-MARKER'
    const input = action(`<Root><PrivateNote>${marker}</PrivateNote><Keep>safe</Keep></Root>`)
    const page = open(input, buildNoahEsActionDisplay(input).outline?.[0]?.cursor)
    expect(page.ok).toBe(true)
    if (!page.ok) return
    const json = JSON.stringify(page.body)
    expect(json).not.toContain(marker)
    expect(json).not.toContain('PrivateNote')
    expect(json).not.toContain('Encrypted')
    expect(json).toContain('safe')
  })

  it('omits a hidden item, marks an Encrypted item label-only, and expands the third item in a repeated element', () => {
    const idMarker = 'REPEATED-IDENTITY-MARKER'
    const opaque = 'QUJD'.repeat(24)
    const publicMarker = 'REPEATED-PUBLIC-MARKER'
    const input = action(
      '<Root>' +
        `<Item><Ssnumber>${idMarker}</Ssnumber></Item>` +
        `<Item>${opaque}</Item>` +
        `<Item><Keep>${publicMarker}</Keep></Item>` +
        '</Root>',
    )
    const detail = buildNoahEsActionDisplay(input)
    const outlineJson = JSON.stringify(detail)
    expect(outlineJson).not.toContain(idMarker)
    expect(outlineJson).not.toContain('Ssnumber')
    expect(outlineJson).not.toContain(opaque.slice(0, 12))
    expect(outlineJson).not.toContain(String(opaque.length))

    const page = open(input, detail.outline?.[0]?.cursor)
    expect(page.ok).toBe(true)
    if (!page.ok) return
    const pageJson = JSON.stringify(page.body)
    expect(pageJson).not.toContain(idMarker)
    expect(pageJson).not.toContain('Ssnumber')
    expect(page.body.nodes).toHaveLength(2)

    expect(page.body.nodes[0]).toEqual({ label: 'Encrypted', encrypted: true })
    expect(page.body.nodes[0]).not.toHaveProperty('value')
    expect(page.body.nodes[0]).not.toHaveProperty('recordedName')
    expect(pageJson).not.toContain(opaque)
    expect(pageJson).not.toContain(opaque.slice(0, 12))
    expect(pageJson).not.toContain(String(opaque.length))

    const third = page.body.nodes[1]
    expect(third?.recordedName).toBe('Item')
    expect(third?.expandable).toBe(true)
    expect(third?.cursor).toEqual(expect.any(String))
    const expanded = open(input, third?.cursor)
    expect(expanded.ok).toBe(true)
    if (!expanded.ok) return
    expect(expanded.body.nodes).toEqual([
      { recordedName: 'Keep', label: 'Keep', unknown: true, value: publicMarker },
    ])
  })

  it('keeps a short unmapped public node', () => {
    const input = action('<Root><UnmappedNote>hello</UnmappedNote></Root>')
    const page = open(input, buildNoahEsActionDisplay(input).outline?.[0]?.cursor)
    expect(page.ok).toBe(true)
    if (!page.ok) return
    expect(page.body.nodes[0]?.value).toBe('hello')
    expect(page.body.nodes[0]?.unknown).toBe(true)
  })

  it('rejects an Encrypted node that still has a value', () => {
    const parsed = noahRecordTreeNodeSchema.safeParse({
      label: 'Encrypted',
      encrypted: true,
      value: 'hidden-body',
    })
    expect(parsed.success).toBe(false)
  })

  it('stops a response at 500 leaves, 32768 bytes, and depth 8', () => {
    expect(MAX_LEAVES).toBe(500)
    expect(MAX_BYTES).toBe(32768)
    expect(MAX_DEPTH).toBe(8)
    const wide = `<Root>${Array.from({ length: MAX_LEAVES + 1 }, (_, index) => `<N${index}>v</N${index}>`).join('')}</Root>`
    const wideInput = action(wide)
    const widePage = open(wideInput, buildNoahEsActionDisplay(wideInput).outline?.[0]?.cursor)
    expect(widePage.ok).toBe(true)
    if (!widePage.ok) return
    expect(widePage.body.nodes).toHaveLength(MAX_LEAVES)
    expect(widePage.body.continuationCursor).toEqual(expect.any(String))
    const rest = open(wideInput, widePage.body.continuationCursor)
    expect(rest.ok).toBe(true)
    if (!rest.ok) return
    expect(rest.body.nodes).toHaveLength(1)

    const huge = 'word '.repeat(Math.ceil(MAX_BYTES / 5) + 10)
    const byteInput = action(`<Root><Big>${huge}</Big><Small>ok</Small></Root>`)
    const bytePage = open(byteInput, buildNoahEsActionDisplay(byteInput).outline?.[0]?.cursor)
    expect(bytePage.ok).toBe(true)
    if (!bytePage.ok) return
    expect(JSON.stringify(bytePage.body)).not.toContain(huge)
    expect(bytePage.body.cutoff?.reason).toBe('byte_limit')
    expect(bytePage.body.cutoff?.limit).toBe(MAX_BYTES)
    expect(JSON.stringify(bytePage.body)).toContain('ok')

    const deepMarker = 'DEEP-MARKER'
    const deep = `<L>${'<L>'.repeat(8)}${deepMarker}${'</L>'.repeat(8)}</L>`
    const deepInput = action(deep)
    let cursor = buildNoahEsActionDisplay(deepInput).outline?.[0]?.cursor
    let sawDepthCutoff = false
    for (let step = 0; step < MAX_DEPTH + 2 && cursor != null; step += 1) {
      const page = open(deepInput, cursor)
      expect(page.ok).toBe(true)
      if (!page.ok) return
      expect(JSON.stringify(page.body)).not.toContain(deepMarker)
      if (
        page.body.cutoff?.reason === 'depth_limit' ||
        page.body.nodes.some((node) => node.cutoff?.reason === 'depth_limit')
      ) {
        sawDepthCutoff = true
      }
      cursor = page.body.nodes.find((node) => node.cursor != null)?.cursor
    }
    expect(sawDepthCutoff).toBe(true)
  })

  it('does not drop later siblings when one branch hits the depth limit', () => {
    const deep = `<L>${'<L>'.repeat(8)}x${'</L>'.repeat(8)}</L>`
    const input = action(`<Root><Deep>${deep}</Deep><Keep>KEEP-MARKER</Keep></Root>`)
    const page = open(input, buildNoahEsActionDisplay(input).outline?.[0]?.cursor)
    expect(page.ok).toBe(true)
    if (!page.ok) return
    expect(page.body.nodes.map((node) => node.recordedName)).toEqual(['Deep', 'Keep'])
  })

  it('refuses expand past the depth limit with a non-expandable reason', () => {
    const input = action(`<L>${'<L>'.repeat(8)}x${'</L>'.repeat(8)}</L>`)
    let cursor = buildNoahEsActionDisplay(input).outline?.[0]?.cursor
    let cutoff = false
    for (let step = 0; step < MAX_DEPTH + 2 && cursor != null; step += 1) {
      const page = open(input, cursor)
      expect(page.ok).toBe(true)
      if (!page.ok) return
      const blocked = page.body.nodes.find((node) => node.cutoff?.reason === 'depth_limit')
      if (blocked != null) {
        expect(blocked.expandable).not.toBe(true)
        cutoff = true
        break
      }
      cursor = page.body.nodes.find((node) => node.cursor != null)?.cursor
    }
    expect(cutoff).toBe(true)
  })

  it('does not decode an action over the display cap', () => {
    const encoded = 'A'.repeat(Math.ceil(((1_048_576 + 16) * 4) / 3))
    const input = action(encoded)
    const result = buildNoahEsActionDisplay(input)
    expect(result.parseRejections?.[0]?.reason).toBe('over_display_cap')
    const page = open(input)
    expect(page.ok).toBe(true)
    if (!page.ok) return
    expect(page.body.presentation).toBe('stub')
    expect(JSON.stringify(page.body)).not.toContain(encoded)
  })

  it('offers show more when public siblings remain inside the budget', () => {
    const xml = `<Root>${Array.from({ length: 3 }, (_, index) => `<N${index}>v</N${index}>`).join('')}</Root>`
    const input = action(xml)
    const page = open(input, buildNoahEsActionDisplay(input).outline?.[0]?.cursor)
    expect(page.ok).toBe(true)
    if (!page.ok) return
    expect(page.body.nodes.length).toBe(3)
    const wide = `<Root>${Array.from({ length: MAX_LEAVES + 1 }, (_, index) => `<N${index}>v</N${index}>`).join('')}</Root>`
    const wideInput = action(wide)
    const widePage = open(wideInput, buildNoahEsActionDisplay(wideInput).outline?.[0]?.cursor)
    expect(widePage.ok).toBe(true)
    if (!widePage.ok) return
    expect(widePage.body.continuationCursor).toBeTruthy()
  })

  it('expands an over_review_budget action that is under the display cap', () => {
    const marker = 'PUBLIC-NOTE'
    const secret = 'NATIONAL-ID-MARKER'
    const photoSecret = 'PHOTO-IDENTITY-MARKER'
    const slot = 'SLOT-MARKER'
    const input = {
      ...action(
        `<Journal><Keep>${marker}</Keep><Ssnumber>${secret}</Ssnumber><Photo>${photoSecret}</Photo></Journal>`,
        {
          privateBlob: slot,
        },
      ),
      reviewBudget: { remainingBytes: 1 },
    }
    const detail = buildNoahEsActionDisplay(input)
    expect(detail.presentation).toBe('stub')
    expect(detail.parseRejections?.[0]?.reason).toBe('over_review_budget')
    expect(detail.expandable).toBe(true)
    expect(JSON.stringify(detail)).not.toContain(marker)
    expect(JSON.stringify(detail)).not.toContain(secret)
    expect(JSON.stringify(detail)).not.toContain(photoSecret)
    expect(JSON.stringify(detail)).not.toContain(slot)
    const logs = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const warns = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const page = open(input)
    const inner = page.ok
      ? open(input, page.body.nodes.find((node) => node.cursor != null)?.cursor)
      : { ok: false as const }
    const logged = [...logs.mock.calls, ...warns.mock.calls, ...errors.mock.calls].join(' ')
    logs.mockRestore()
    warns.mockRestore()
    errors.mockRestore()
    expect(page.ok).toBe(true)
    if (!page.ok || !inner.ok) return
    const json = JSON.stringify(inner.body)
    expect(json).toContain(marker)
    expect(json).not.toContain(secret)
    expect(json).not.toContain(photoSecret)
    expect(json).not.toContain(slot)
    expect(JSON.stringify(page.body)).not.toContain(secret)
    expect(JSON.stringify(page.body)).not.toContain(photoSecret)
    expect(JSON.stringify(page.body)).not.toContain(slot)
    expect(page.body.nodes.length).toBeLessThanOrEqual(MAX_LEAVES)
    expect(logged).not.toContain(secret)
    expect(logged).not.toContain(photoSecret)
    expect(logged).not.toContain(slot)
  })

  it('a crafted cursor does not return a hidden body', () => {
    const secret = 'NATIONAL-ID-MARKER'
    const photoSecret = 'PHOTO-IDENTITY-MARKER'
    const slot = 'SLOT-MARKER-VALUE'
    const input = action(
      `<Root><Ssnumber>${secret}</Ssnumber><Photo>${photoSecret}</Photo><Keep>safe</Keep></Root>`,
      {
        privateBlob: slot,
      },
    )
    const aimed = open(input, encodeNoahRecordCursor({ i: [0], from: 0 }))
    expect(aimed.ok).toBe(true)
    if (!aimed.ok) return
    expect(JSON.stringify(aimed.body)).not.toContain(secret)
    expect(JSON.stringify(aimed.body)).not.toContain(photoSecret)
    expect(JSON.stringify(aimed.body)).not.toContain(slot)
    expect(JSON.stringify(aimed.body)).toContain('safe')
    const junk = open(input, Buffer.from(secret, 'utf8').toString('base64url'))
    expect(junk.ok).toBe(false)
    const skipped = open(input, encodeNoahRecordCursor({ i: [4], from: 0 }))
    expect(skipped.ok).toBe(true)
    if (!skipped.ok) return
    expect(JSON.stringify(skipped.body)).not.toContain(secret)
    expect(JSON.stringify(skipped.body)).not.toContain(photoSecret)
    expect(JSON.stringify(skipped.body)).not.toContain(slot)
  })
})
