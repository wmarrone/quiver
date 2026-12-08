import { questionnaireSchema } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { staffAnswerRows } from './staffAnswerRows'

const schema = questionnaireSchema.parse({
  schemaVersion: 1,
  sections: [{ id: 'main', title: 'Main', order: 0 }],
  scaleDefinitions: [
    {
      id: 'likert',
      min: 1,
      max: 7,
      step: 1,
      pointLabels: {
        '1': 'Low',
        '2': 'Two',
        '3': 'Three',
        '4': 'Four',
        '5': 'Five',
        '6': 'Six',
        '7': 'High',
      },
    },
  ],
  questions: [
    {
      id: 'symptoms',
      type: 'scale_grid',
      prompt: 'Symptoms',
      required: true,
      sectionId: 'main',
      order: 0,
      rows: [
        { id: 'hearing', prompt: 'Hearing', scaleDefinitionId: 'likert' },
        { id: 'tinnitus', prompt: 'Tinnitus', scaleDefinitionId: 'likert' },
      ],
    },
    {
      id: 'conditions',
      type: 'row_grid',
      prompt: 'Conditions',
      required: true,
      sectionId: 'main',
      order: 1,
      rows: [{ id: 'tinnitus', prompt: 'Tinnitus' }],
      columns: [
        {
          id: 'had',
          type: 'single_select',
          prompt: 'Had it',
          required: true,
          options: [
            { code: 'yes', label: 'Yes' },
            { code: 'no', label: 'No' },
          ],
        },
        {
          id: 'details',
          type: 'free_text',
          prompt: 'Details',
          required: false,
          multiline: false,
        },
      ],
    },
    {
      id: 'contact',
      type: 'composite',
      prompt: 'Emergency contact',
      required: false,
      sectionId: 'main',
      order: 2,
      subFields: [
        { id: 'name', type: 'free_text', prompt: 'Name', required: false },
        { id: 'phone', type: 'free_text', prompt: 'Phone', required: false },
      ],
    },
    {
      id: 'reason',
      type: 'free_text',
      prompt: 'Reason for visit',
      required: false,
      sectionId: 'main',
      order: 3,
    },
  ],
})

describe('staffAnswerRows grids', () => {
  it('lists the grid prompt and the stored point label, and skips a hidden row by default', () => {
    const question = schema.questions[0]
    if (question == null) throw new Error('missing scale grid')
    const rows = staffAnswerRows(question, { 'symptoms.hearing': 6 }, schema.scaleDefinitions)
    expect(rows.map((row) => row.prompt)).toEqual(['Symptoms', 'Hearing'])
    expect(rows[1]?.text).toBe('Six')
    expect(rows.map((row) => row.key)).not.toContain('symptoms.tinnitus')
  })

  it('lists the skip prompt and value', () => {
    const question = schema.questions[0]
    if (question == null || question.type !== 'scale_grid') throw new Error('missing scale grid')
    const withSkip = {
      ...question,
      skip: { enabled: true, prompt: 'None of these apply' },
    }
    const rows = staffAnswerRows(withSkip, { 'symptoms.skip': true }, schema.scaleDefinitions)
    expect(rows.map((row) => [row.prompt, row.text])).toEqual([
      ['Symptoms', '—'],
      ['None of these apply', 'true'],
    ])
  })

  it('lists a stored row-grid column and omits a hidden one by default', () => {
    const question = schema.questions[1]
    if (question == null) throw new Error('missing row grid')
    const rows = staffAnswerRows(question, { 'conditions.tinnitus.had': 'no' })
    expect(rows.map((row) => [row.prompt, row.text])).toEqual([
      ['Conditions', '—'],
      ['Tinnitus, Had it', 'No'],
    ])
  })

  it('FLO45P-2: supports includeUnanswered and overrideText to distinguish Not available vs Not answered', () => {
    const scaleGrid = schema.questions[0]!
    const rowGrid = schema.questions[1]!
    const composite = schema.questions[2]!
    const leaf = schema.questions[3]!

    const unverified = new Set(['symptoms.tinnitus', 'conditions.tinnitus.details'])
    const opts = {
      includeUnanswered: true,
      formatMissing: () => 'Not answered',
      overrideText: (path: string) => (unverified.has(path) ? 'Not available' : undefined),
    }

    expect(
      staffAnswerRows(scaleGrid, { 'symptoms.hearing': 6 }, schema.scaleDefinitions, opts).map(
        (r) => [r.key, r.text],
      ),
    ).toEqual([
      ['symptoms', '—'],
      ['symptoms.hearing', 'Six'],
      ['symptoms.tinnitus', 'Not available'],
    ])

    expect(
      staffAnswerRows(rowGrid, { 'conditions.tinnitus.had': 'yes' }, [], opts).map((r) => [
        r.key,
        r.text,
      ]),
    ).toEqual([
      ['conditions', '—'],
      ['conditions.tinnitus.had', 'Yes'],
      ['conditions.tinnitus.details', 'Not available'],
    ])

    expect(
      staffAnswerRows(composite, { 'contact.name': 'Alex Synthetic' }, [], opts).map((r) => [
        r.key,
        r.text,
      ]),
    ).toEqual([
      ['contact', '—'],
      ['contact.name', 'Alex Synthetic'],
      ['contact.phone', 'Not answered'],
    ])

    expect(staffAnswerRows(leaf, {}, [], opts).map((r) => [r.key, r.text])).toEqual([
      ['reason', 'Not answered'],
    ])

    // Leaf override + .other row
    const leafOverride = staffAnswerRows(
      leaf,
      { reason: 'ignored', 'reason.other': 'extra detail' },
      [],
      {
        includeUnanswered: true,
        overrideText: (p) => (p === 'reason' ? 'Not available' : undefined),
      },
    )
    expect(leafOverride.map((r) => [r.key, r.text])).toEqual([
      ['reason', 'Not available'],
      ['reason.other', 'extra detail'],
    ])

    // Default includeUnanswered: false omits missing composite subfields; default formatMissing uses "Not answered"
    expect(staffAnswerRows(composite, { 'contact.name': 'Alex' }).map((r) => r.key)).toEqual([
      'contact',
      'contact.name',
    ])
    expect(staffAnswerRows(leaf, {}, [], { includeUnanswered: true }).map((r) => r.text)).toEqual([
      'Not answered',
    ])
  })
})
