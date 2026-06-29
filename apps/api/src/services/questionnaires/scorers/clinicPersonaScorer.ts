import type { QuestionnaireAnswers, QuestionnaireSchema, StoredScore } from '@quiver/types'
import type { ModuleScorer } from '../scoring.js'

/** Reverse-coded question ids (q1..q32). Proprietary — server only. */
const REVERSE_QUESTION_IDS = new Set([
  'q2',
  'q6',
  'q8',
  'q10',
  'q12',
  'q14',
  'q16',
  'q17',
  'q21',
  'q25',
  'q31',
])

type AxisKey = 'clinical' | 'value' | 'demand' | 'operating' | 'payer' | 'capacity'

type Confidence = 'strong' | 'moderate' | 'low'

type PersonaKey =
  | 'benefit_closer'
  | 'generalist'
  | 'premium_seller'
  | 'tripp'
  | 'purist'
  | 'confident_educator'
  | 'survivalist'

const CONFIDENCE_WEIGHT: Record<Confidence, number> = {
  strong: 3,
  moderate: 1.5,
  low: 0.5,
}

const AXES: Array<{ key: AxisKey; questionIds: string[] }> = [
  { key: 'clinical', questionIds: ['q1', 'q2', 'q3', 'q4', 'q24', 'q28'] },
  { key: 'value', questionIds: ['q5', 'q6', 'q7', 'q8', 'q30'] },
  { key: 'demand', questionIds: ['q9', 'q10', 'q11', 'q12', 'q27'] },
  { key: 'operating', questionIds: ['q13', 'q14', 'q15', 'q16', 'q31'] },
  { key: 'payer', questionIds: ['q17', 'q18', 'q19'] },
  { key: 'capacity', questionIds: ['q20', 'q21', 'q22', 'q25', 'q29'] },
]

const PERSONAS: Array<{
  key: PersonaKey
  matrix: Array<{ range: [number, number]; confidence: Confidence }>
}> = [
  {
    key: 'benefit_closer',
    matrix: [
      { range: [2, 3], confidence: 'moderate' },
      { range: [1, 2], confidence: 'low' },
      { range: [2, 3], confidence: 'moderate' },
      { range: [2, 3], confidence: 'moderate' },
      { range: [1, 2], confidence: 'low' },
      { range: [4, 5], confidence: 'strong' },
    ],
  },
  {
    key: 'generalist',
    matrix: [
      { range: [2, 3], confidence: 'moderate' },
      { range: [2, 3], confidence: 'moderate' },
      { range: [2, 3], confidence: 'moderate' },
      { range: [2, 3], confidence: 'low' },
      { range: [2, 3], confidence: 'moderate' },
      { range: [2, 3], confidence: 'moderate' },
    ],
  },
  {
    key: 'premium_seller',
    matrix: [
      { range: [3, 3], confidence: 'moderate' },
      { range: [4, 5], confidence: 'strong' },
      { range: [1, 2], confidence: 'low' },
      { range: [2, 3], confidence: 'moderate' },
      { range: [4, 5], confidence: 'strong' },
      { range: [1, 2], confidence: 'low' },
    ],
  },
  {
    key: 'tripp',
    matrix: [
      { range: [3, 4], confidence: 'strong' },
      { range: [1, 2], confidence: 'low' },
      { range: [3, 3], confidence: 'moderate' },
      { range: [4, 5], confidence: 'strong' },
      { range: [4, 5], confidence: 'strong' },
      { range: [4, 5], confidence: 'strong' },
    ],
  },
  {
    key: 'purist',
    matrix: [
      { range: [4, 5], confidence: 'strong' },
      { range: [3, 4], confidence: 'moderate' },
      { range: [1, 2], confidence: 'low' },
      { range: [3, 4], confidence: 'moderate' },
      { range: [3, 4], confidence: 'moderate' },
      { range: [2, 3], confidence: 'moderate' },
    ],
  },
  {
    key: 'confident_educator',
    matrix: [
      { range: [4, 4], confidence: 'strong' },
      { range: [4, 4], confidence: 'strong' },
      { range: [3, 3], confidence: 'moderate' },
      { range: [3, 3], confidence: 'moderate' },
      { range: [4, 4], confidence: 'strong' },
      { range: [2, 3], confidence: 'moderate' },
    ],
  },
  {
    key: 'survivalist',
    matrix: [
      { range: [2, 3], confidence: 'moderate' },
      { range: [2, 3], confidence: 'moderate' },
      { range: [2, 3], confidence: 'moderate' },
      { range: [1, 2], confidence: 'low' },
      { range: [2, 3], confidence: 'moderate' },
      { range: [2, 3], confidence: 'moderate' },
    ],
  },
]

function parseLikertAnswer(raw: unknown): number | 'dk' | null {
  if (raw === 'dk') return 'dk'
  if (typeof raw === 'number' && raw >= 1 && raw <= 5) return raw
  if (typeof raw === 'string') {
    if (raw === 'dk') return 'dk'
    const n = parseInt(raw, 10)
    if (n >= 1 && n <= 5) return n
  }
  return null
}

function effectiveScore(questionId: string, raw: unknown): number | null {
  const ans = parseLikertAnswer(raw)
  if (ans == null || ans === 'dk') return null
  return REVERSE_QUESTION_IDS.has(questionId) ? 6 - ans : ans
}

export function computeAxisScores(answers: QuestionnaireAnswers): Record<AxisKey, number | null> {
  const axisScores = {} as Record<AxisKey, number | null>
  for (const axis of AXES) {
    const used: number[] = []
    for (const qid of axis.questionIds) {
      const eff = effectiveScore(qid, answers[qid])
      if (eff != null) used.push(eff)
    }
    axisScores[axis.key] = used.length === 0 ? null : used.reduce((a, b) => a + b, 0) / used.length
  }
  return axisScores
}

function scoreCell(
  userScore: number | null,
  cell: { range: [number, number]; confidence: Confidence },
): { penalty: number; max: number } {
  const w = CONFIDENCE_WEIGHT[cell.confidence]
  if (userScore == null) {
    return { penalty: 0, max: w * 4 }
  }
  const [lo, hi] = cell.range
  let d = 0
  if (userScore < lo) d = lo - userScore
  else if (userScore > hi) d = userScore - hi
  return { penalty: w * d, max: w * 4 }
}

export function rankPersonas(axisScores: Record<AxisKey, number | null>): Array<{
  personaKey: PersonaKey
  fit: number
  penalty: number
}> {
  const results = PERSONAS.map((p) => {
    let totalPenalty = 0
    let maxPenalty = 0
    for (let i = 0; i < AXES.length; i++) {
      const axis = AXES[i]!
      const cell = p.matrix[i]!
      const userScore = axisScores[axis.key]
      const { penalty, max } = scoreCell(userScore, cell)
      totalPenalty += penalty
      maxPenalty += max
    }
    const fit = maxPenalty === 0 ? 0 : Math.max(0, 1 - totalPenalty / maxPenalty)
    return { personaKey: p.key, fit, penalty: totalPenalty }
  })
  results.sort((a, b) => a.penalty - b.penalty)
  return results
}

/** Server-side clinic persona scorer (proprietary IP). */
export const clinicPersonaScorer: ModuleScorer = (
  _schema: QuestionnaireSchema,
  answers: QuestionnaireAnswers,
): StoredScore => {
  const axisScores = computeAxisScores(answers)
  const ranked = rankPersonas(axisScores)
  const top = ranked[0]!

  const subscales: Record<string, number> = {}
  for (const axis of AXES) {
    const v = axisScores[axis.key]
    if (v != null) subscales[`axis_${axis.key}`] = v
  }
  for (const r of ranked) {
    subscales[`persona_${r.personaKey}`] = r.fit * 100
  }

  return {
    name: 'clinic_persona',
    value: top.fit * 100,
    band: top.personaKey,
    subscales,
  }
}

/** Exported for tests — build ideal answers targeting midpoints of persona axis ranges. */
export function buildIdealAnswersForPersona(personaKey: PersonaKey): QuestionnaireAnswers {
  const persona = PERSONAS.find((p) => p.key === personaKey)
  if (persona == null) throw new Error(`Unknown persona: ${personaKey}`)

  const targetByAxis = new Map<AxisKey, number>()
  for (let i = 0; i < AXES.length; i++) {
    const axis = AXES[i]!
    const [lo, hi] = persona.matrix[i]!.range
    targetByAxis.set(axis.key, (lo + hi) / 2)
  }

  const answers: QuestionnaireAnswers = {}
  for (const axis of AXES) {
    const target = targetByAxis.get(axis.key)!
    for (const qid of axis.questionIds) {
      const reverse = REVERSE_QUESTION_IDS.has(qid)
      const raw = reverse ? 6 - Math.round(target) : Math.round(target)
      const clamped = Math.max(1, Math.min(5, raw))
      answers[qid] = String(clamped)
    }
  }
  return answers
}

export type { AxisKey, PersonaKey, Confidence }
