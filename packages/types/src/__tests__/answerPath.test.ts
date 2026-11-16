import { describe, expect, it } from 'vitest'
import { isPriorAddressablePath, parseAnswerPath } from '../schemas/questionnaires/answerPath.js'
import { addressablePathsFor } from '../schemas/questionnaires/itemTypes/registry.js'
import { questionnaireSchema, type Question } from '../schemas/questionnaires.js'

function question(type: Question['type'], id: string): Question {
  const base = {
    id,
    prompt: 'Prompt',
    required: true,
    sectionId: 'main',
    order: 0,
  }
  if (type === 'single_select' || type === 'multi_select') {
    return { ...base, type, options: [{ code: 'yes', label: 'Yes' }] } as Question
  }
  if (type === 'numeric') return { ...base, type, min: 0, max: 10, integerOnly: false } as Question
  if (type === 'scale') return { ...base, type, min: 0, max: 5, step: 1 } as Question
  if (type === 'free_text') return { ...base, type, multiline: false } as Question
  if (type === 'boolean') {
    return { ...base, type, trueLabel: 'Yes', falseLabel: 'No' } as Question
  }
  return { ...base, type: 'date' } as Question
}

describe('parseAnswerPath', () => {
  it('answerPathAcceptsThreeShapes', () => {
    expect(parseAnswerPath('qid')).toBe('qid')
    expect(parseAnswerPath('qid.sub')).toBe('qid.sub')
    expect(parseAnswerPath('qid.row.col')).toBe('qid.row.col')
    for (const raw of ['qid.row.col.extra', 'qid.', '.qid', 'Qid', '']) {
      expect(() => parseAnswerPath(raw)).toThrow(/invalid answer path/)
    }
  })

  it('answerPathRejectsReservedNames', () => {
    for (const raw of [
      'constructor',
      'prototype',
      '__proto__',
      'q1.constructor',
      'q1.prototype.x',
      'constructor.q1',
    ]) {
      expect(() => parseAnswerPath(raw)).toThrow(/invalid answer path/)
    }
    const reservedId = questionnaireSchema.safeParse({
      schemaVersion: 1,
      sections: [{ id: 'main', title: 'Main', order: 0 }],
      questions: [question('boolean', 'constructor')],
    })
    expect(reservedId.success).toBe(false)
    const badSubscale = questionnaireSchema.safeParse({
      schemaVersion: 1,
      sections: [{ id: 'main', title: 'Main', order: 0 }],
      questions: [question('numeric', 'q1')],
      scoring: [
        {
          kind: 'declarative',
          name: 'total',
          terms: [{ path: 'q1', weight: 1 }],
          subscales: [{ name: 'part', termPaths: ['q1.constructor'] }],
        },
      ],
    })
    expect(badSubscale.success).toBe(false)
  })
})

describe('addressablePaths', () => {
  it('addressablePathsIsTheQuestionId', () => {
    const types = [
      'single_select',
      'multi_select',
      'free_text',
      'numeric',
      'scale',
      'date',
      'boolean',
    ] as const
    for (const type of types) {
      const def = question(type, 'hearing_q')
      expect(addressablePathsFor(def)).toEqual(['hearing_q'])
    }
  })
})

describe('isPriorAddressablePath', () => {
  it('priorPathAllowsEarlierItemAndEarlierSibling', () => {
    const earlier = parseAnswerPath('earlier')
    const later = parseAnswerPath('later')
    const first = parseAnswerPath('qid')
    const second = parseAnswerPath('qid.sub')
    expect(
      isPriorAddressablePath({
        sameQuestion: false,
        referencedOwnerOrder: 0,
        ruleOwnerOrder: 1,
        ownerPaths: [earlier],
        referencedPath: earlier,
        attachedPath: later,
      }),
    ).toBe(true)
    expect(
      isPriorAddressablePath({
        sameQuestion: false,
        referencedOwnerOrder: 1,
        ruleOwnerOrder: 1,
        ownerPaths: [later],
        referencedPath: later,
        attachedPath: earlier,
      }),
    ).toBe(false)
    const siblings = [first, second]
    expect(
      isPriorAddressablePath({
        sameQuestion: true,
        referencedOwnerOrder: 0,
        ruleOwnerOrder: 0,
        ownerPaths: siblings,
        referencedPath: first,
        attachedPath: second,
      }),
    ).toBe(true)
    expect(
      isPriorAddressablePath({
        sameQuestion: true,
        referencedOwnerOrder: 0,
        ruleOwnerOrder: 0,
        ownerPaths: siblings,
        referencedPath: second,
        attachedPath: first,
      }),
    ).toBe(false)
    expect(
      isPriorAddressablePath({
        sameQuestion: true,
        referencedOwnerOrder: 0,
        ruleOwnerOrder: 0,
        ownerPaths: [first],
        referencedPath: second,
        attachedPath: first,
      }),
    ).toBe(false)
  })
})
