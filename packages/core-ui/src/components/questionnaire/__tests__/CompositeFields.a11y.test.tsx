import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { useState } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import {
  questionnaireSchema,
  validateCompositeFields,
  type QuestionnaireSchema,
} from '@quiver/types'
import { describe, expect, it, vi } from 'vitest'
import { JsonCodeBlock } from '../../json-code-block.js'
import { CompositeFields } from '../CompositeFields.js'
import { QuestionnaireRunner } from '../QuestionnaireRunner.js'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../../')

function schema(questions: unknown[], sections?: unknown[]): QuestionnaireSchema {
  return questionnaireSchema.parse({
    schemaVersion: 1,
    sections: sections ?? [{ id: 'main', title: 'Main', order: 0 }],
    questions,
  })
}

function RunnerHarness({
  schema: value,
  initial = {},
}: {
  schema: QuestionnaireSchema
  initial?: Record<string, unknown>
}) {
  const [answers, setAnswers] = useState(initial)
  return (
    <QuestionnaireRunner
      schema={value}
      answers={answers}
      onChange={setAnswers}
      onSubmit={vi.fn()}
    />
  )
}

function renderRunner(value: QuestionnaireSchema, answers: Record<string, unknown> = {}) {
  return render(<RunnerHarness schema={value} initial={answers} />)
}

describe('composite fields', () => {
  it('compositeRendersNumberAndUnit', () => {
    renderRunner(
      schema([
        {
          id: 'duration',
          type: 'composite',
          prompt: 'Duration',
          required: true,
          sectionId: 'main',
          order: 0,
          subFields: [
            { id: 'value', type: 'numeric', prompt: 'Number of years', required: true },
            {
              id: 'unit',
              type: 'single_select',
              prompt: 'Unit',
              required: true,
              options: [
                { code: 'years', label: 'Years' },
                { code: 'months', label: 'Months' },
              ],
            },
          ],
        },
      ]),
    )
    expect(screen.getByText(/Number of years/)).toBeInTheDocument()
    expect(screen.getByText('Unit')).toBeInTheDocument()
  })

  it('earSurgeryYesRevealsDetails', () => {
    const value = schema([
      {
        id: 'ear_surgery',
        type: 'composite',
        prompt: 'History',
        required: true,
        sectionId: 'main',
        order: 0,
        subFields: [
          {
            id: 'had',
            type: 'boolean',
            prompt: 'Ear surgery',
            required: true,
            trueLabel: 'Yes',
            falseLabel: 'No',
          },
          {
            id: 'details',
            type: 'free_text',
            prompt: 'Which ear',
            required: true,
            multiline: false,
            showIf: { operator: 'equals', path: 'ear_surgery.had', value: true },
          },
        ],
      },
    ])
    const shown = renderRunner(value, { 'ear_surgery.had': true })
    expect(screen.getByRole('textbox', { name: /Which ear/ })).toBeInTheDocument()
    shown.unmount()
    render(<RunnerHarness schema={value} initial={{ 'ear_surgery.had': false }} />)
    expect(screen.queryByRole('textbox', { name: /Which ear/ })).not.toBeInTheDocument()
  })

  it('otherRevealsSpecifyField', () => {
    const value = schema([
      select('hear', 'How did you hear about us', 0),
      select('referral', 'Referral source', 1),
    ])
    renderRunner(value, {})
    fireEvent.click(withinGroup('How did you hear about us', 'Other'))
    fireEvent.click(withinGroup('Referral source', 'Other'))
    expect(
      screen.getByRole('textbox', { name: 'How did you hear about us, Other, Please specify' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('textbox', { name: 'Referral source, Other, Please specify' }),
    ).toBeInTheDocument()
    fireEvent.click(withinGroup('How did you hear about us', 'Clinic'))
    expect(
      screen.queryByRole('textbox', { name: 'How did you hear about us, Other, Please specify' }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('textbox', { name: 'Referral source, Other, Please specify' }),
    ).toBeInTheDocument()
  })

  it('freeTextSubFieldRendersAsText', () => {
    const markup = '<img src=x onerror=alert(1)>'
    renderRunner(
      schema([
        {
          id: 'ear_surgery',
          type: 'composite',
          prompt: 'History',
          required: true,
          sectionId: 'main',
          order: 0,
          subFields: [
            {
              id: 'had',
              type: 'boolean',
              prompt: 'Ear surgery',
              required: true,
              trueLabel: 'Yes',
              falseLabel: 'No',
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
      ]),
      { 'ear_surgery.had': true, 'ear_surgery.details': markup },
    )
    expect(screen.getByRole('textbox', { name: /Details/ })).toHaveValue(markup)
    expect(document.querySelector('img')).toBeNull()
  })

  it('subFieldLabelsAreAssociated', () => {
    renderRunner(
      schema([
        {
          id: 'ear_surgery',
          type: 'composite',
          prompt: 'History',
          required: true,
          sectionId: 'main',
          order: 0,
          subFields: [
            {
              id: 'had',
              type: 'boolean',
              prompt: 'Ear surgery',
              required: true,
              trueLabel: 'Yes',
              falseLabel: 'No',
            },
            {
              id: 'details',
              type: 'free_text',
              prompt: 'Details',
              required: true,
              multiline: false,
            },
          ],
        },
        {
          id: 'onset',
          type: 'composite',
          prompt: 'Start',
          required: true,
          sectionId: 'main',
          order: 1,
          subFields: [
            {
              id: 'mode',
              type: 'single_select',
              prompt: 'When did it start',
              required: true,
              options: [
                { code: 'years', label: 'Years' },
                { code: 'event', label: 'Event' },
              ],
            },
            { id: 'years', type: 'numeric', prompt: 'Years ago', required: false },
          ],
        },
        {
          id: 'duration',
          type: 'composite',
          prompt: 'Length',
          required: true,
          sectionId: 'main',
          order: 2,
          subFields: [
            { id: 'value', type: 'numeric', prompt: 'Count', required: false },
            {
              id: 'unit',
              type: 'single_select',
              prompt: 'Unit',
              required: true,
              options: [
                { code: 'years', label: 'Years' },
                { code: 'months', label: 'Months' },
              ],
            },
          ],
        },
      ]),
      { 'ear_surgery.had': true },
    )
    for (const [name, id] of [
      ['Ear surgery', 'q-ear_surgery.had-label'],
      ['When did it start', 'q-onset.mode-label'],
      ['Unit', 'q-duration.unit-label'],
    ] as const) {
      const group = screen.getByRole('radiogroup', { name })
      expect(group).toHaveAttribute('aria-labelledby', id)
      expect(document.getElementById(id.replace(/-label$/, ''))).toBeNull()
    }
    expect(screen.getByRole('textbox', { name: /Details/ })).toHaveAttribute(
      'id',
      'q-ear_surgery.details',
    )
    const roots = document.querySelectorAll('.flex.w-full.flex-col.gap-4')
    expect(roots.length).toBeGreaterThan(0)
    for (const root of roots) {
      expect(root.className).toContain('flex-col')
      expect(root.className).toContain('w-full')
      expect(root.className).not.toContain('flex-row')
    }
    expect(document.querySelector('.max-w-2xl')).not.toBeNull()
  })

  it('jumpToFirstErrorMapsSubFieldAndOtherToQuestion', () => {
    const value = schema(
      [
        {
          id: 'intro_note',
          type: 'free_text',
          prompt: 'Intro note',
          required: false,
          sectionId: 'intro',
          order: 0,
          multiline: false,
        },
        {
          id: 'ear_surgery',
          type: 'composite',
          prompt: 'History',
          required: true,
          sectionId: 'surgery',
          order: 1,
          subFields: [
            {
              id: 'had',
              type: 'boolean',
              prompt: 'Ear surgery',
              required: true,
              trueLabel: 'Yes',
              falseLabel: 'No',
            },
            {
              id: 'details',
              type: 'free_text',
              prompt: 'Details',
              required: true,
              multiline: false,
              showIf: { operator: 'equals', path: 'ear_surgery.had', value: true },
            },
          ],
        },
        {
          id: 'hear',
          type: 'single_select',
          prompt: 'How did you hear about us',
          required: true,
          sectionId: 'source',
          order: 2,
          options: [
            { code: 'clinic', label: 'Clinic' },
            { code: 'other', label: 'Other', allowOther: true },
          ],
        },
        {
          id: 'done_note',
          type: 'free_text',
          prompt: 'Done note',
          required: false,
          sectionId: 'done',
          order: 3,
          multiline: false,
        },
      ],
      [
        { id: 'intro', title: 'Intro', order: 0 },
        { id: 'surgery', title: 'Surgery', order: 1 },
        { id: 'source', title: 'Source', order: 2 },
        { id: 'done', title: 'Done', order: 3 },
      ],
    )
    const first = renderRunner(value, { 'ear_surgery.had': true })
    expect(screen.getByText('Intro')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByText('Surgery')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByText('Surgery')).toBeInTheDocument()
    first.unmount()
    const other = schema(
      [
        {
          id: 'intro_note',
          type: 'free_text',
          prompt: 'Intro note',
          required: false,
          sectionId: 'intro',
          order: 0,
          multiline: false,
        },
        {
          id: 'hear',
          type: 'single_select',
          prompt: 'How did you hear about us',
          required: true,
          sectionId: 'source',
          order: 1,
          options: [
            { code: 'clinic', label: 'Clinic' },
            { code: 'other', label: 'Other', allowOther: true },
          ],
        },
      ],
      [
        { id: 'intro', title: 'Intro', order: 0 },
        { id: 'source', title: 'Source', order: 1 },
      ],
    )
    render(<RunnerHarness schema={other} initial={{ hear: 'other' }} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Next' })[0]!)
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    expect(screen.getAllByText('Source').length).toBeGreaterThan(0)
  })

  it('pruneAndRendererHonorPrefix', () => {
    const def = schema([
      {
        id: 'onset',
        type: 'composite',
        prompt: 'Onset',
        required: true,
        sectionId: 'main',
        order: 0,
        subFields: [
          {
            id: 'mode',
            type: 'single_select',
            prompt: 'Mode',
            required: true,
            options: [
              { code: 'years', label: 'Years' },
              { code: 'event', label: 'Event' },
            ],
          },
          {
            id: 'years',
            type: 'numeric',
            prompt: 'Years',
            required: false,
            showIf: { operator: 'equals', path: 'onset.mode', value: 'years' },
          },
          {
            id: 'event',
            type: 'free_text',
            prompt: 'Event text',
            required: false,
            multiline: false,
            showIf: { operator: 'equals', path: 'onset.mode', value: 'event' },
          },
        ],
      },
    ]).questions[0]
    if (def?.type !== 'composite') throw new Error('expected composite')
    const raw = {
      'visit.row1.mode': 'years',
      'visit.row1.event': 'last spring',
      'onset.mode': 'event',
    }
    expect(
      validateCompositeFields(def, raw, 'visit.row1', {}).answers['visit.row1.event'],
    ).toBeUndefined()
    render(<CompositeFields question={def} answers={raw} accepted={{}} prefix="visit.row1" />)
    expect(screen.queryByRole('textbox', { name: /Event text/ })).not.toBeInTheDocument()
  })

  it('rawAnswerRendersFormulaAndMarkupAsText', () => {
    render(<JsonCodeBlock value={{ details: '<img src=x>', formula: '=1+1' }} />)
    expect(document.querySelector('img')).toBeNull()
    expect(document.body.textContent).toContain('<img src=x>')
    expect(document.body.textContent).toContain('=1+1')
  })

  it('questionnaireScreensDoNotRenderHtmlOrMarkdown', () => {
    const roots = [
      path.join(REPO, 'packages/core-ui/src/components/questionnaire'),
      path.join(REPO, 'apps/web/src/routes/admin/questionnaires'),
    ]
    const banned = [
      'dangerouslySetInnerHTML',
      'innerHTML',
      'react-markdown',
      'ReactMarkdown',
      'marked(',
      'MarkdownView',
    ]
    const offenders: string[] = []
    for (const root of roots) {
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const full = path.join(dir, name)
          if (statSync(full).isDirectory()) {
            if (name === '__tests__') continue
            walk(full)
            continue
          }
          if (full.includes(`${path.sep}__tests__${path.sep}`)) continue
          const source = readFileSync(full, 'utf8')
          if (banned.some((token) => source.includes(token))) offenders.push(full)
        }
      }
      walk(root)
    }
    expect(offenders).toEqual([])
  })
})

function select(id: string, prompt: string, order: number) {
  return {
    id,
    type: 'single_select',
    prompt,
    required: true,
    sectionId: 'main',
    order,
    options: [
      { code: 'clinic', label: 'Clinic' },
      { code: 'other', label: 'Other', allowOther: true },
    ],
  }
}

function withinGroup(groupName: string, optionName: string): HTMLElement {
  return within(screen.getByRole('radiogroup', { name: groupName })).getByRole('radio', {
    name: optionName,
  })
}
