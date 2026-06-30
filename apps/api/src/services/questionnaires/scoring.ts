import { createHash } from 'node:crypto'
import type {
  DeclarativeScoringDefinition,
  Question,
  QuestionnaireAnswers,
  QuestionnaireSchema,
  ScoringProvenance,
  StoredScore,
} from '@quiver/types'
import {
  parseQuestionnaireSchema,
  validateQuestionnaireAnswers,
  isLegacyStubSchema,
} from '@quiver/types'

export type ResponseValidationError = {
  questionId: string
  message: string
}

export function validateResponseForSubmit(
  schemaRaw: unknown,
  answers: QuestionnaireAnswers,
):
  | { ok: true; schema: QuestionnaireSchema; answers: QuestionnaireAnswers }
  | { ok: false; errors: ResponseValidationError[] } {
  if (isLegacyStubSchema(schemaRaw)) {
    return {
      ok: true,
      schema: {
        schemaVersion: 1,
        sections: [{ id: 'main', title: 'Main', order: 0 }],
        questions: [],
      },
      answers,
    }
  }
  let schema: QuestionnaireSchema
  try {
    schema = parseQuestionnaireSchema(schemaRaw)
  } catch {
    return {
      ok: false,
      errors: [{ questionId: '_schema', message: 'Invalid questionnaire schema' }],
    }
  }
  const result = validateQuestionnaireAnswers(schema, answers)
  if (!result.ok) return { ok: false, errors: result.errors }
  return { ok: true, schema, answers: result.answers }
}

function hashConfig(config: unknown): string {
  return createHash('sha256').update(JSON.stringify(config)).digest('hex').slice(0, 16)
}

function resolveTermValue(
  term: DeclarativeScoringDefinition['terms'][number],
  answers: QuestionnaireAnswers,
  _questionsById: Map<string, Question>,
): number {
  const raw = answers[term.questionId]
  if (raw === undefined || raw === null) return 0

  if (Array.isArray(raw)) {
    if (term.optionWeights == null) return 0
    return raw.reduce((sum, code) => sum + (term.optionWeights![String(code)] ?? 0), 0)
  }

  if (term.optionWeights != null) {
    return term.optionWeights[String(raw)] ?? 0
  }

  if (typeof raw === 'number') {
    return (term.weight ?? 1) * raw
  }

  if (typeof raw === 'boolean') {
    return raw ? (term.weight ?? 1) : 0
  }

  return 0
}

/** Cutoff bands use inclusive [min, max] when both bounds are set. */
function resolveBand(
  value: number,
  cutoffs: DeclarativeScoringDefinition['cutoffs'],
): string | undefined {
  if (cutoffs == null || cutoffs.length === 0) return undefined
  for (const c of cutoffs) {
    const aboveMin = c.min == null || value >= c.min
    const belowMax = c.max == null || value <= c.max
    if (aboveMin && belowMax) return c.label
  }
  return undefined
}

export function computeDeclarativeScore(
  definition: DeclarativeScoringDefinition,
  schema: QuestionnaireSchema,
  answers: QuestionnaireAnswers,
): { score: StoredScore; provenance: ScoringProvenance } {
  const questionsById = new Map(schema.questions.map((q) => [q.id, q]))
  let total = 0
  for (const term of definition.terms) {
    total += resolveTermValue(term, answers, questionsById)
  }

  const subscales: Record<string, number> = {}
  if (definition.subscales != null) {
    for (const sub of definition.subscales) {
      let subTotal = 0
      for (const term of definition.terms) {
        if (sub.termQuestionIds.includes(term.questionId)) {
          subTotal += resolveTermValue(term, answers, questionsById)
        }
      }
      subscales[sub.name] = subTotal
    }
  }

  const provenance: ScoringProvenance = {
    kind: 'declarative',
    algorithmName: definition.name,
    configHash: hashConfig(definition),
  }

  return {
    score: {
      name: definition.name,
      value: total,
      band: resolveBand(total, definition.cutoffs),
      subscales: Object.keys(subscales).length > 0 ? subscales : undefined,
    },
    provenance,
  }
}

export type ModuleScorer = (
  schema: QuestionnaireSchema,
  answers: QuestionnaireAnswers,
) => StoredScore

const moduleRegistry = new Map<string, ModuleScorer>()

/** Register a pluggable scorer module (complex instruments). */
export function registerScorerModule(name: string, version: string, scorer: ModuleScorer): void {
  moduleRegistry.set(`${name}@${version}`, scorer)
}

export function computeScores(
  schemaRaw: unknown,
  answers: QuestionnaireAnswers,
): { scores: StoredScore[]; provenance: ScoringProvenance[] } {
  if (isLegacyStubSchema(schemaRaw)) {
    return { scores: [], provenance: [] }
  }
  const schema = parseQuestionnaireSchema(schemaRaw)
  const scores: StoredScore[] = []
  const provenance: ScoringProvenance[] = []

  for (const def of schema.scoring ?? []) {
    if (def.kind === 'declarative') {
      const { score, provenance: p } = computeDeclarativeScore(def, schema, answers)
      scores.push(score)
      provenance.push(p)
    } else {
      const key = `${def.moduleName}@${def.moduleVersion}`
      const scorer = moduleRegistry.get(key)
      if (scorer == null) {
        throw new Error(`Scorer module not registered: ${key}`)
      }
      const score = scorer(schema, answers)
      scores.push({ ...score, name: def.name })
      provenance.push({
        kind: 'module',
        moduleName: def.moduleName,
        moduleVersion: def.moduleVersion,
      })
    }
  }

  return { scores, provenance }
}
