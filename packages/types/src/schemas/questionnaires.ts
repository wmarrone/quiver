import { z } from 'zod'

/** Launch question types (FEAT-26). */
export const QUESTION_TYPES = [
  'single_select',
  'multi_select',
  'free_text',
  'numeric',
  'scale',
  'date',
  'boolean',
] as const
export type QuestionType = (typeof QUESTION_TYPES)[number]

const questionIdField = z
  .string()
  .min(1, 'question id is required')
  .max(64, 'question id is too long')
  .regex(/^[a-z][a-z0-9_]*$/, 'question id must be snake_case starting with a letter')

const sectionIdField = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9_]*$/, 'section id must be snake_case starting with a letter')

const isoDateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD')

export const selectOptionSchema = z.object({
  code: z.string().min(1).max(32),
  label: z.string().min(1).max(500),
})

export type SelectOption = z.infer<typeof selectOptionSchema>

/** Simple conditional display: show question when a prior answer matches. */
export const showIfRuleSchema = z.discriminatedUnion('operator', [
  z
    .object({
      operator: z.literal('equals'),
      questionId: questionIdField,
      value: z.union([z.string(), z.number(), z.boolean()]),
    })
    .strict(),
  z
    .object({
      operator: z.literal('in'),
      questionId: questionIdField,
      values: z.array(z.union([z.string(), z.number(), z.boolean()])).min(1),
    })
    .strict(),
  z
    .object({
      operator: z.literal('answered'),
      questionId: questionIdField,
    })
    .strict(),
])

export type ShowIfRule = z.infer<typeof showIfRuleSchema>

const questionBaseSchema = z.object({
  id: questionIdField,
  prompt: z.string().min(1).max(2000),
  helpText: z.string().max(2000).optional(),
  required: z.boolean().default(true),
  sectionId: sectionIdField,
  order: z.number().int().min(0),
  showIf: showIfRuleSchema.optional(),
})

export const singleSelectQuestionSchema = questionBaseSchema.extend({
  type: z.literal('single_select'),
  options: z.array(selectOptionSchema).min(1),
})

export const multiSelectQuestionSchema = questionBaseSchema.extend({
  type: z.literal('multi_select'),
  options: z.array(selectOptionSchema).min(1),
  minSelections: z.number().int().min(0).optional(),
  maxSelections: z.number().int().positive().optional(),
})

export const freeTextQuestionSchema = questionBaseSchema.extend({
  type: z.literal('free_text'),
  maxLength: z.number().int().positive().max(10000).optional(),
  multiline: z.boolean().default(false),
})

export const numericQuestionSchema = questionBaseSchema.extend({
  type: z.literal('numeric'),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().positive().optional(),
  integerOnly: z.boolean().default(false),
})

export const scaleQuestionSchema = questionBaseSchema.extend({
  type: z.literal('scale'),
  min: z.number().int(),
  max: z.number().int(),
  step: z.number().int().positive().default(1),
  minLabel: z.string().max(200).optional(),
  maxLabel: z.string().max(200).optional(),
})

export const dateQuestionSchema = questionBaseSchema.extend({
  type: z.literal('date'),
  minDate: isoDateField.optional(),
  maxDate: isoDateField.optional(),
})

export const booleanQuestionSchema = questionBaseSchema.extend({
  type: z.literal('boolean'),
  trueLabel: z.string().max(200).default('Yes'),
  falseLabel: z.string().max(200).default('No'),
})

export const questionSchema = z.discriminatedUnion('type', [
  singleSelectQuestionSchema,
  multiSelectQuestionSchema,
  freeTextQuestionSchema,
  numericQuestionSchema,
  scaleQuestionSchema,
  dateQuestionSchema,
  booleanQuestionSchema,
])

export type Question = z.infer<typeof questionSchema>

export const sectionSchema = z.object({
  id: sectionIdField,
  title: z.string().min(1).max(500),
  description: z.string().max(2000).optional(),
  order: z.number().int().min(0),
})

export type QuestionnaireSection = z.infer<typeof sectionSchema>

/** Weighted term in a declarative score. */
export const scoreTermSchema = z.object({
  questionId: questionIdField,
  /** When omitted, raw answer value is used (numeric/scale). For select, option code weight. */
  weight: z.number().optional(),
  /** Map option code -> weight for select/scale questions. */
  optionWeights: z.record(z.string(), z.number()).optional(),
})

export type ScoreTerm = z.infer<typeof scoreTermSchema>

export const scoreCutoffSchema = z.object({
  min: z.number().optional(),
  max: z.number().optional(),
  label: z.string().min(1).max(200),
})

export type ScoreCutoff = z.infer<typeof scoreCutoffSchema>

export const declarativeScoringSchema = z
  .object({
    kind: z.literal('declarative'),
    name: z.string().min(1).max(64),
    description: z.string().max(500).optional(),
    terms: z.array(scoreTermSchema).min(1),
    /** Optional subscale groupings — each produces a named sub-score plus optional total. */
    subscales: z
      .array(
        z.object({
          name: z.string().min(1).max(64),
          termQuestionIds: z.array(questionIdField).min(1),
        }),
      )
      .optional(),
    cutoffs: z.array(scoreCutoffSchema).optional(),
  })
  .strict()

export const moduleScoringSchema = z
  .object({
    kind: z.literal('module'),
    name: z.string().min(1).max(64),
    description: z.string().max(500).optional(),
    moduleName: z.string().min(1).max(64),
    moduleVersion: z.string().min(1).max(32),
  })
  .strict()

export const scoringDefinitionSchema = z.discriminatedUnion('kind', [
  declarativeScoringSchema,
  moduleScoringSchema,
])

export type ScoringDefinition = z.infer<typeof scoringDefinitionSchema>
export type DeclarativeScoringDefinition = z.infer<typeof declarativeScoringSchema>
export type ModuleScoringDefinition = z.infer<typeof moduleScoringSchema>

export const questionnaireMetadataSchema = z
  .object({
    description: z.string().max(2000).optional(),
    domain: z.string().max(100).optional(),
    category: z.string().max(100).optional(),
    intendedPersonas: z.array(z.string().max(64)).optional(),
    intendedApps: z.array(z.string().max(64)).optional(),
  })
  .strict()

export type QuestionnaireMetadata = z.infer<typeof questionnaireMetadataSchema>

/** Respondent-facing attribution / licensing notice (versioned with the definition). */
export const questionnaireAttributionSchema = z
  .object({
    shortText: z.string().min(1).max(500),
    fullText: z.string().min(1).max(8000).optional(),
    modalTitle: z.string().min(1).max(200).optional(),
  })
  .strict()

export type QuestionnaireAttribution = z.infer<typeof questionnaireAttributionSchema>

/** Full questionnaire definition schema stored in workflow_definition.schema. */
export const questionnaireSchema = z
  .object({
    schemaVersion: z.literal(1),
    sections: z.array(sectionSchema).min(1),
    questions: z.array(questionSchema).min(1),
    scoring: z.array(scoringDefinitionSchema).optional(),
    metadata: questionnaireMetadataSchema.optional(),
    attribution: questionnaireAttributionSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const sectionIds = new Set(data.sections.map((s) => s.id))
    const questionIds = new Set<string>()
    for (const q of data.questions) {
      if (questionIds.has(q.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `duplicate question id: ${q.id}`,
          path: ['questions'],
        })
      }
      questionIds.add(q.id)
      if (!sectionIds.has(q.sectionId)) {
        ctx.addIssue({
          code: 'custom',
          message: `question ${q.id} references unknown section ${q.sectionId}`,
          path: ['questions'],
        })
      }
      if (q.showIf != null) {
        const ref = data.questions.find((x) => x.id === q.showIf!.questionId)
        if (ref == null) {
          ctx.addIssue({
            code: 'custom',
            message: `question ${q.id} showIf references unknown question ${q.showIf.questionId}`,
            path: ['questions'],
          })
        } else if (ref.order >= q.order) {
          ctx.addIssue({
            code: 'custom',
            message: `question ${q.id} showIf must reference a prior question`,
            path: ['questions'],
          })
        } else {
          const refCodes = selectOptionCodes(ref)
          if (refCodes != null) {
            if (q.showIf.operator === 'equals' && typeof q.showIf.value === 'string') {
              if (!refCodes.has(q.showIf.value)) {
                ctx.addIssue({
                  code: 'custom',
                  message: `question ${q.id} showIf value "${q.showIf.value}" is not a valid option for ${ref.id}`,
                  path: ['questions'],
                })
              }
            }
            if (q.showIf.operator === 'in') {
              for (const v of q.showIf.values) {
                if (typeof v === 'string' && !refCodes.has(v)) {
                  ctx.addIssue({
                    code: 'custom',
                    message: `question ${q.id} showIf value "${v}" is not a valid option for ${ref.id}`,
                    path: ['questions'],
                  })
                }
              }
            }
          }
        }
      }
    }
    const questionsById = new Map(data.questions.map((q) => [q.id, q]))
    const scoreNames = new Set<string>()
    for (const s of data.scoring ?? []) {
      if (scoreNames.has(s.name)) {
        ctx.addIssue({
          code: 'custom',
          message: `duplicate scoring name: ${s.name}`,
          path: ['scoring'],
        })
      }
      scoreNames.add(s.name)
      if (s.kind === 'declarative') {
        if (s.cutoffs != null) {
          for (let i = 0; i < s.cutoffs.length; i++) {
            for (let j = i + 1; j < s.cutoffs.length; j++) {
              if (cutoffsOverlap(s.cutoffs[i], s.cutoffs[j])) {
                ctx.addIssue({
                  code: 'custom',
                  message: `scoring ${s.name} cutoffs overlap: "${s.cutoffs[i].label}" and "${s.cutoffs[j].label}"`,
                  path: ['scoring'],
                })
              }
            }
          }
        }
        for (const term of s.terms) {
          const q = questionsById.get(term.questionId)
          if (q == null) {
            ctx.addIssue({
              code: 'custom',
              message: `scoring term references unknown question ${term.questionId}`,
              path: ['scoring'],
            })
            continue
          }
          if (q.type === 'single_select' || q.type === 'multi_select') {
            if (term.optionWeights == null) {
              ctx.addIssue({
                code: 'custom',
                message: `scoring term for select question ${term.questionId} requires optionWeights`,
                path: ['scoring'],
              })
            } else {
              const codes = selectOptionCodes(q)!
              for (const key of Object.keys(term.optionWeights)) {
                if (!codes.has(key)) {
                  ctx.addIssue({
                    code: 'custom',
                    message: `scoring optionWeights key "${key}" is not a valid option for ${term.questionId}`,
                    path: ['scoring'],
                  })
                }
              }
            }
          }
        }
      }
    }
  })

export type QuestionnaireSchema = z.infer<typeof questionnaireSchema>

/** Stored derived score with provenance. */
export type StoredScore = {
  name: string
  value: number
  band?: string
  subscales?: Record<string, number>
}

export type ScoringProvenance =
  | { kind: 'declarative'; algorithmName: string; configHash: string }
  | { kind: 'module'; moduleName: string; moduleVersion: string }

export type QuestionnaireAnswers = Record<string, unknown>

function selectOptionCodes(question: Question): Set<string> | null {
  if (question.type === 'single_select' || question.type === 'multi_select') {
    return new Set(question.options.map((o) => o.code))
  }
  return null
}

function cutoffBounds(c: ScoreCutoff): { min: number; max: number } {
  return {
    min: c.min ?? Number.NEGATIVE_INFINITY,
    max: c.max ?? Number.POSITIVE_INFINITY,
  }
}

/** Cutoff bands use inclusive [min, max] bounds when both are set. */
function cutoffsOverlap(a: ScoreCutoff, b: ScoreCutoff): boolean {
  const ra = cutoffBounds(a)
  const rb = cutoffBounds(b)
  return ra.min <= rb.max && rb.min <= ra.max
}

/** Keep only answers for currently visible questions. */
export function pruneToVisibleAnswers(
  schema: QuestionnaireSchema,
  answers: QuestionnaireAnswers,
): QuestionnaireAnswers {
  const visibleIds = new Set(visibleQuestions(schema, answers).map((q) => q.id))
  const pruned: QuestionnaireAnswers = {}
  for (const id of visibleIds) {
    if (answers[id] !== undefined) {
      pruned[id] = answers[id]
    }
  }
  return pruned
}

/** Evaluate whether a showIf rule passes given current answers. */
export function evaluateShowIf(rule: ShowIfRule, answers: QuestionnaireAnswers): boolean {
  const answer = answers[rule.questionId]
  switch (rule.operator) {
    case 'equals':
      return answer === rule.value
    case 'in':
      if (Array.isArray(answer)) {
        return answer.some((a) => rule.values.some((v) => v === a))
      }
      return rule.values.some((v) => v === answer)
    case 'answered':
      return answer !== undefined && answer !== null && answer !== ''
  }
}

/** Questions visible given current answers (conditional display applied). */
export function visibleQuestions(
  schema: QuestionnaireSchema,
  answers: QuestionnaireAnswers,
): Question[] {
  return schema.questions.filter((q) => {
    if (q.showIf == null) return true
    return evaluateShowIf(q.showIf, answers)
  })
}

function isAnswerEmpty(value: unknown): boolean {
  if (value === undefined || value === null) return true
  if (typeof value === 'string' && value.trim() === '') return true
  if (Array.isArray(value) && value.length === 0) return true
  return false
}

function buildAnswerFieldSchema(question: Question): z.ZodTypeAny {
  switch (question.type) {
    case 'single_select': {
      const codes = question.options.map((o) => o.code) as [string, ...string[]]
      return z.enum(codes)
    }
    case 'multi_select': {
      const codes = question.options.map((o) => o.code) as [string, ...string[]]
      let s = z.array(z.enum(codes))
      if (question.minSelections != null) {
        s = s.min(question.minSelections)
      }
      if (question.maxSelections != null) {
        s = s.max(question.maxSelections)
      }
      return s
    }
    case 'free_text': {
      let s = z.string()
      if (question.maxLength != null) {
        s = s.max(question.maxLength)
      }
      return s
    }
    case 'numeric': {
      let s = z.number()
      if (question.min != null) s = s.min(question.min)
      if (question.max != null) s = s.max(question.max)
      if (question.integerOnly) s = s.int()
      return s
    }
    case 'scale': {
      let s = z.number().int().min(question.min).max(question.max)
      if (question.step != null && question.step > 1) {
        s = s.refine(
          (v) => (v - question.min) % question.step === 0,
          `value must align to step ${question.step}`,
        )
      }
      return s
    }
    case 'date': {
      let s = isoDateField
      if (question.minDate != null) {
        s = s.refine((d) => d >= question.minDate!, 'date is before minimum')
      }
      if (question.maxDate != null) {
        s = s.refine((d) => d <= question.maxDate!, 'date is after maximum')
      }
      return s
    }
    case 'boolean':
      return z.boolean()
  }
}

export type AnswerValidationResult =
  | { ok: true; answers: QuestionnaireAnswers }
  | { ok: false; errors: Array<{ questionId: string; message: string }> }

/**
 * Validate answers against a questionnaire schema for submit.
 * Only validates visible questions; required hidden questions are skipped.
 */
export function validateQuestionnaireAnswers(
  schema: QuestionnaireSchema,
  answers: QuestionnaireAnswers,
): AnswerValidationResult {
  const visible = visibleQuestions(schema, answers)
  const errors: Array<{ questionId: string; message: string }> = []

  for (const q of visible) {
    const raw = answers[q.id]
    if (q.required && isAnswerEmpty(raw)) {
      errors.push({ questionId: q.id, message: 'This question is required' })
      continue
    }
    if (!q.required && isAnswerEmpty(raw)) continue

    const fieldSchema = buildAnswerFieldSchema(q)
    const parsed = fieldSchema.safeParse(raw)
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join('; ') || 'Invalid answer'
      errors.push({ questionId: q.id, message: msg })
    }
  }

  if (errors.length > 0) return { ok: false, errors }
  return { ok: true, answers: pruneToVisibleAnswers(schema, answers) }
}

/** Parse and validate a stored questionnaire schema JSON blob. */
export function parseQuestionnaireSchema(raw: unknown): QuestionnaireSchema {
  return questionnaireSchema.parse(raw)
}

const EMPTY_RENDER_SCHEMA: QuestionnaireSchema = {
  schemaVersion: 1,
  sections: [{ id: 'main', title: 'Main', order: 0 }],
  questions: [],
}

/**
 * Coerce stored workflow_definition.schema for the generic renderer.
 * Legacy INFRA-40 stubs ({ version, fields }) and invalid blobs become an empty shell.
 */
export function normalizeQuestionnaireSchemaForRender(raw: unknown): QuestionnaireSchema {
  if (isLegacyStubSchema(raw)) {
    return EMPTY_RENDER_SCHEMA
  }
  try {
    return parseQuestionnaireSchema(raw)
  } catch {
    return EMPTY_RENDER_SCHEMA
  }
}

/** Legacy INFRA-40 placeholder before FEAT-26 schema shipped. */
export function isLegacyStubSchema(raw: unknown): boolean {
  if (raw == null || typeof raw !== 'object') return false
  const o = raw as Record<string, unknown>
  return (
    typeof o.version === 'number' &&
    Array.isArray(o.fields) &&
    o.schemaVersion === undefined &&
    o.questions === undefined
  )
}

/** Slug for the all-types test questionnaire (FEAT-26 first slice). */
export const TEST_ALL_TYPES_QUESTIONNAIRE_SLUG = 'test-all-types'
