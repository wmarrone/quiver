import { questionnaireSchema } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { staffAnswerRows } from './answerRows'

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
  ],
})

describe('staffAnswerRows grids', () => {
  it('lists the grid prompt and the stored point label, and skips a hidden row', () => {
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

  it('lists a stored row-grid column and omits a hidden one', () => {
    const question = schema.questions[1]
    if (question == null) throw new Error('missing row grid')
    const rows = staffAnswerRows(question, { 'conditions.tinnitus.had': 'no' })
    expect(rows.map((row) => [row.prompt, row.text])).toEqual([
      ['Conditions', '—'],
      ['Tinnitus, Had it', 'No'],
    ])
  })
})
