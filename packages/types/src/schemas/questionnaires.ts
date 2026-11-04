import { z } from 'zod'
import { answerMessageForCode } from './questionnaires/answerIssue.js'
import { isPriorAddressablePath, tryParseAnswerPath } from './questionnaires/answerPath.js'
import {
  answerPathField,
  sectionIdField,
  type ShowIfRule,
} from './questionnaires/itemTypes/shared.js'
import {
  addressablePathsFor,
  answerSchemaFor,
  booleanQuestionSchema,
  dateQuestionSchema,
  formatRegisteredAnswer,
  freeTextQuestionSchema,
  isEmptyAnswer,
  type itemTypeRegistry,
  multiSelectQuestionSchema,
  numericQuestionSchema,
  optionCodesFor,
  pruneRegisteredAnswer,
  scaleQuestionSchema,
  singleSelectQuestionSchema,
} from './questionnaires/itemTypes/registry.js'

export {
  isPriorAddressablePath,
  parseAnswerPath,
  tryParseAnswerPath,
} from './questionnaires/answerPath.js'
export type { AnswerPath } from './questionnaires/answerPath.js'
export { formatDefaultAnswer } from './questionnaires/itemTypes/formatDefaultAnswer.js'
export { selectOptionSchema, showIfRuleSchema } from './questionnaires/itemTypes/shared.js'
export type { SelectOption, ShowIfRule } from './questionnaires/itemTypes/shared.js'
export {
  singleSelectQuestionSchema,
  multiSelectQuestionSchema,
  freeTextQuestionSchema,
  numericQuestionSchema,
  scaleQuestionSchema,
  dateQuestionSchema,
  booleanQuestionSchema,
}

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

type _RegistryMissing = Exclude<QuestionType, keyof typeof itemTypeRegistry>
type _RegistryExtra = Exclude<keyof typeof itemTypeRegistry, QuestionType>
const _registryMatchesQuestionTypes: [_RegistryMissing] extends [never]
  ? [_RegistryExtra] extends [never]
    ? true
    : never
  : never = true
void _registryMatchesQuestionTypes

const definitionSchemas = [
  singleSelectQuestionSchema,
  multiSelectQuestionSchema,
  freeTextQuestionSchema,
  numericQuestionSchema,
  scaleQuestionSchema,
  dateQuestionSchema,
  booleanQuestionSchema,
] as const

type DefinitionTypeAt<I extends keyof typeof definitionSchemas & number> = z.infer<
  (typeof definitionSchemas)[I]
>['type']
type _DefinitionOrder = [
  DefinitionTypeAt<0>,
  DefinitionTypeAt<1>,
  DefinitionTypeAt<2>,
  DefinitionTypeAt<3>,
  DefinitionTypeAt<4>,
  DefinitionTypeAt<5>,
  DefinitionTypeAt<6>,
] extends typeof QUESTION_TYPES
  ? true
  : never
const _definitionOrderMatchesQuestionTypes: _DefinitionOrder = true
void _definitionOrderMatchesQuestionTypes

export const questionSchema = z.discriminatedUnion('type', definitionSchemas)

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
  path: answerPathField,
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
          termPaths: z.array(answerPathField).min(1),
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
    questions: z.array(questionSchema).min(0),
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
        const referencedPath = tryParseAnswerPath(q.showIf.path)
        if (referencedPath == null) continue
        const ref = ownerOfPath(data.questions, referencedPath)
        const attached = addressablePathsFor(q)[0]
        const prior =
          ref != null &&
          attached != null &&
          isPriorAddressablePath({
            sameQuestion: ref.id === q.id,
            referencedOwnerOrder: ref.order,
            ruleOwnerOrder: q.order,
            ownerPaths: addressablePathsFor(ref),
            referencedPath,
            attachedPath: attached,
          })
        if (ref == null || !prior) {
          ctx.addIssue({
            code: 'custom',
            message: `question ${q.id} showIf must reference a prior path`,
            path: ['questions'],
          })
        } else {
          const refCodes = optionCodesFor(ref)
          if (refCodes != null) {
            if (
              (q.showIf.operator === 'equals' || q.showIf.operator === 'not_equals') &&
              typeof q.showIf.value === 'string' &&
              !refCodes.has(q.showIf.value)
            ) {
              ctx.addIssue({
                code: 'custom',
                message: `question ${q.id} showIf value is not a valid option for ${ref.id}`,
                path: ['questions'],
              })
            }
            if (q.showIf.operator === 'in') {
              for (const v of q.showIf.values) {
                if (typeof v === 'string' && !refCodes.has(v)) {
                  ctx.addIssue({
                    code: 'custom',
                    message: `question ${q.id} showIf value is not a valid option for ${ref.id}`,
                    path: ['questions'],
                  })
                }
              }
            }
          }
        }
      }
    }
    const addressable = new Set<string>()
    for (const q of data.questions) {
      for (const path of addressablePathsFor(q)) addressable.add(path)
    }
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
          const q = ownerOfPath(data.questions, term.path)
          if (q == null || !addressable.has(term.path)) {
            ctx.addIssue({
              code: 'custom',
              message: `scoring term references unknown path`,
              path: ['scoring'],
            })
            continue
          }
          const codes = optionCodesFor(q)
          if (codes != null) {
            if (term.optionWeights == null) {
              ctx.addIssue({
                code: 'custom',
                message: `scoring term for select question ${q.id} requires optionWeights`,
                path: ['scoring'],
              })
            } else {
              for (const key of Object.keys(term.optionWeights)) {
                if (!codes.has(key)) {
                  ctx.addIssue({
                    code: 'custom',
                    message: `scoring optionWeights key "${key}" is not a valid option for ${q.id}`,
                    path: ['scoring'],
                  })
                }
              }
            }
          }
        }
        for (const sub of s.subscales ?? []) {
          for (const termPath of sub.termPaths) {
            if (!addressable.has(termPath)) {
              ctx.addIssue({
                code: 'custom',
                message: `scoring subscale references unknown path`,
                path: ['scoring'],
              })
            }
          }
        }
      }
    }
  })

function ownerOfPath(questions: readonly Question[], path: string): Question | undefined {
  return questions.find((q) => addressablePathsFor(q).some((candidate) => candidate === path))
}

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

function ownAnswerKeys(answers: QuestionnaireAnswers): string[] {
  return Object.keys(answers).filter((key) => Object.hasOwn(answers, key))
}

function selectedAnswerMessage(issues: readonly unknown[]): string {
  for (const issue of issues) {
    if (issue == null || typeof issue !== 'object' || !('params' in issue)) continue
    const params = issue.params
    if (params == null || typeof params !== 'object' || !('code' in params)) continue
    const code = params.code
    if (typeof code !== 'string') continue
    const message = answerMessageForCode(code)
    if (message != null) return message
  }
  return 'Invalid answer'
}

function answerAt(answers: QuestionnaireAnswers, path: string): unknown {
  return Object.hasOwn(answers, path) ? answers[path] : undefined
}

function optionSelected(answer: unknown, value: string | number | boolean): boolean {
  if (Array.isArray(answer)) return answer.includes(value)
  return answer === value
}

/** Drop hidden paths. Calls each visible type's prune and copies only visible own keys. */
export function omitHiddenAnswers(
  schema: QuestionnaireSchema,
  answers: QuestionnaireAnswers,
): QuestionnaireAnswers {
  const visibleIds = new Set(visibleQuestions(schema, answers).map((q) => q.id))
  const omitted: QuestionnaireAnswers = {}
  for (const q of schema.questions) {
    if (!visibleIds.has(q.id)) continue
    for (const path of addressablePathsFor(q)) {
      if (!Object.hasOwn(answers, path)) continue
      omitted[path] = pruneRegisteredAnswer(q, answers[path])
    }
  }
  return omitted
}

/** Keep only answers for currently visible questions. */
export function pruneToVisibleAnswers(
  schema: QuestionnaireSchema,
  answers: QuestionnaireAnswers,
): QuestionnaireAnswers {
  return omitHiddenAnswers(schema, answers)
}

/** Evaluate whether a showIf rule passes given current answers. */
export function evaluateShowIf(rule: ShowIfRule, answers: QuestionnaireAnswers): boolean {
  const answer = answerAt(answers, rule.path)
  switch (rule.operator) {
    case 'equals':
      return optionSelected(answer, rule.value)
    case 'not_equals':
      if (!Object.hasOwn(answers, rule.path)) return false
      return !optionSelected(answer, rule.value)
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
  const ordered = schema.questions
    .map((question, index) => ({ question, index }))
    .sort((a, b) => a.question.order - b.question.order || a.index - b.index)
  const accepted: QuestionnaireAnswers = {}
  const visible: Question[] = []
  for (const { question } of ordered) {
    if (question.showIf != null && !evaluateShowIf(question.showIf, accepted)) continue
    visible.push(question)
    for (const path of addressablePathsFor(question)) {
      if (Object.hasOwn(answers, path)) accepted[path] = answers[path]
    }
  }
  return visible
}

export type AnswerValidationError = {
  questionId: string
  message: string
  count?: number
}

export type AnswerValidationResult =
  | { ok: true; answers: QuestionnaireAnswers }
  | { ok: false; errors: AnswerValidationError[] }

/**
 * Validate answers against a questionnaire schema for submit.
 * Unknown keys are rejected. Hidden paths are omitted. Required hidden questions are skipped.
 */
export function validateQuestionnaireAnswers(
  schema: QuestionnaireSchema,
  answers: QuestionnaireAnswers,
): AnswerValidationResult {
  const errors: AnswerValidationError[] = []
  const allowed = new Set<string>()
  for (const q of schema.questions) {
    for (const path of addressablePathsFor(q)) allowed.add(path)
  }
  const unknownCount = ownAnswerKeys(answers).filter((key) => !allowed.has(key)).length
  if (unknownCount > 0) {
    errors.push({ questionId: '_unknown', message: 'Unknown answer key', count: unknownCount })
  }

  const visible = visibleQuestions(schema, answers)
  for (const q of visible) {
    const raw = answerAt(answers, q.id)
    if (q.required && isEmptyAnswer(q, raw)) {
      errors.push({ questionId: q.id, message: 'This question is required' })
      continue
    }
    if (!q.required && isEmptyAnswer(q, raw)) continue

    const fieldSchema = answerSchemaFor(q)
    const parsed = fieldSchema.safeParse(raw)
    if (!parsed.success) {
      errors.push({ questionId: q.id, message: selectedAnswerMessage(parsed.error.issues) })
    }
  }

  if (errors.length > 0) return { ok: false, errors }
  return { ok: true, answers: omitHiddenAnswers(schema, answers) }
}

/** Staff display string for a question that is present on the schema. */
export function formatAnswer(def: Question, answer: unknown): string {
  return formatRegisteredAnswer(def, answer)
}

/** Parse and validate a stored questionnaire schema JSON blob. */
export function parseQuestionnaireSchema(raw: unknown): QuestionnaireSchema {
  return questionnaireSchema.parse(raw)
}

export type QuestionnaireRenderState =
  | { status: 'schema'; schema: QuestionnaireSchema }
  | { status: 'update-required' }

/**
 * Parse a stored definition for the generic renderer.
 * A valid document, including one with no questions, is `schema`.
 * Any parse failure is `update-required`.
 */
export function normalizeQuestionnaireSchemaForRender(raw: unknown): QuestionnaireRenderState {
  try {
    return { status: 'schema', schema: parseQuestionnaireSchema(raw) }
  } catch {
    return { status: 'update-required' }
  }
}

/** Slug for the all-types test questionnaire (FEAT-26 first slice). */
export const TEST_ALL_TYPES_QUESTIONNAIRE_SLUG = 'test-all-types'
