import { describe, expect, it } from 'vitest'
import { questionnaireSchema } from '../../questionnaires.js'

const base = {
  schemaVersion: 1 as const,
  sections: [{ id: 'main', title: 'Main', order: 0 }],
}

describe('consent item', () => {
  it('parses an acknowledgment item that points at a document key', () => {
    const parsed = questionnaireSchema.parse({
      ...base,
      questions: [
        {
          id: 'npp',
          type: 'consent',
          prompt: 'Notice',
          documentKey: 'npp',
          required: true,
          sectionId: 'main',
          order: 0,
        },
      ],
    })
    expect(parsed.questions[0]).toMatchObject({ type: 'consent', documentKey: 'npp' })
  })

  it('rejects a score term on a consent path', () => {
    const result = questionnaireSchema.safeParse({
      ...base,
      questions: [
        {
          id: 'npp',
          type: 'consent',
          prompt: 'Notice',
          documentKey: 'npp',
          required: true,
          sectionId: 'main',
          order: 0,
        },
      ],
      scoring: [
        {
          kind: 'declarative',
          name: 'total',
          terms: [{ path: 'npp', weight: 1 }],
        },
      ],
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(
        result.error.issues.some((issue) => issue.message === 'consent questions are not scored'),
      ).toBe(true)
    }
  })
})
