import { createHash } from 'node:crypto'
import {
  sunoFormDetailsSchema,
  sunoFormIdSchema,
  sunoQuestionIdSchema,
  type SunoFormDetails,
  type SunoFormQuestion,
} from '@quiver/types'
import { isRecord } from './guards'
import { canonicalizeJson } from './sunoPatientHashRecipe'

/**
 * Isolated Suno intake form & submission parser (Q221-M1, Q221-F5).
 *
 * Enforces completed-submissions-only (`Q221-F5`): payloads missing an explicit
 * completed status indicator are skipped cleanly rather than guessed.
 */

const COMPLETED_STATUS_VALUES = new Set(['completed', 'complete', 'submitted', 'finalized'])

export type ParsedSunoSubmissionAnswer = {
  readonly questionId: string
  readonly label: string | null
  readonly rawValue: unknown
}

export type ParsedSunoIntakeSubmission = {
  readonly sunoSubmissionId: string
  readonly sunoFormId: string
  readonly sunoPatientId: string | null
  readonly sunoAppointmentId: string | null
  readonly originalSubmittedAt: Date
  readonly updatedAt: Date
  readonly answers: readonly ParsedSunoSubmissionAnswer[]
}

export type ParseSunoIntakeSubmissionResult =
  | { readonly kind: 'completed'; readonly submission: ParsedSunoIntakeSubmission }
  | { readonly kind: 'skipped_incomplete'; readonly sunoSubmissionId: string | null }
  | { readonly kind: 'invalid'; readonly reason: string }

function stringOrNull(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : null
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value)
  }
  return null
}

function dateOrNull(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = new Date(value)
    if (!Number.isNaN(parsed.getTime())) return parsed
  }
  return null
}

function extractOptions(raw: Record<string, unknown>): string[] {
  const candidates = raw.options ?? raw.choices ?? raw.allowed_values
  if (!Array.isArray(candidates)) return []
  const out: string[] = []
  for (const entry of candidates) {
    if (typeof entry === 'string' && entry.trim().length > 0) {
      out.push(entry.trim())
    } else if (isRecord(entry)) {
      const label = stringOrNull(entry.label ?? entry.text ?? entry.name ?? entry.value)
      if (label != null) out.push(label)
    }
  }
  return out
}

export function computeSunoFormSchemaFingerprint(details: SunoFormDetails): string {
  const canonical = canonicalizeJson({
    formId: details.formId,
    questions: [...details.questions]
      .sort((a, b) => a.questionId.localeCompare(b.questionId))
      .map((q) => ({
        questionId: q.questionId,
        label: q.label.trim(),
        fieldType: q.fieldType,
        required: q.required,
        options: q.options,
      })),
  })
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex')
}

export function parseSunoFormDetails(
  raw: unknown,
  fallbackFormId: string,
): { readonly details: SunoFormDetails; readonly fingerprint: string } {
  if (!isRecord(raw)) {
    throw new Error('Expected Suno form details object')
  }
  const safeFormId = sunoFormIdSchema.parse(stringOrNull(raw.id ?? raw.form_id) ?? fallbackFormId)
  const title = stringOrNull(raw.title ?? raw.name ?? raw.form_title)
  const rawQuestions = raw.questions ?? raw.fields ?? raw.items
  if (!Array.isArray(rawQuestions)) {
    throw new Error('Expected Suno form details to include questions array')
  }

  const questions: SunoFormQuestion[] = []
  const seenIds = new Set<string>()
  for (const item of rawQuestions) {
    if (!isRecord(item)) continue
    const rawId = stringOrNull(item.id ?? item.question_id ?? item.key ?? item.field_id)
    if (rawId == null) continue
    const parsedId = sunoQuestionIdSchema.safeParse(rawId)
    if (!parsedId.success || seenIds.has(parsedId.data)) continue
    seenIds.add(parsedId.data)

    questions.push({
      questionId: parsedId.data,
      label: stringOrNull(item.label ?? item.text ?? item.prompt ?? item.title) ?? parsedId.data,
      fieldType: stringOrNull(item.field_type ?? item.type ?? item.input_type) ?? 'text',
      required: item.required === true || item.is_required === true,
      options: extractOptions(item),
    })
  }

  const details = sunoFormDetailsSchema.parse({
    formId: safeFormId,
    title,
    questions,
  })
  return {
    details,
    fingerprint: computeSunoFormSchemaFingerprint(details),
  }
}

function isCompletedSubmission(raw: Record<string, unknown>): boolean {
  const statusStr = stringOrNull(raw.status ?? raw.submission_status ?? raw.state)
  if (statusStr != null) {
    return COMPLETED_STATUS_VALUES.has(statusStr.toLowerCase())
  }
  if (typeof raw.is_completed === 'boolean') return raw.is_completed
  if (typeof raw.completed === 'boolean') return raw.completed
  return false
}

function extractSubmissionAnswers(raw: Record<string, unknown>): ParsedSunoSubmissionAnswer[] {
  const rawAnswers = raw.answers ?? raw.responses ?? raw.fields
  const out: ParsedSunoSubmissionAnswer[] = []

  if (Array.isArray(rawAnswers)) {
    for (const item of rawAnswers) {
      if (!isRecord(item)) continue
      const rawId = stringOrNull(item.question_id ?? item.field_id ?? item.id ?? item.key)
      if (rawId == null) continue
      const parsedId = sunoQuestionIdSchema.safeParse(rawId)
      if (!parsedId.success) continue
      out.push({
        questionId: parsedId.data,
        label: stringOrNull(item.label ?? item.question_label ?? item.prompt ?? item.title),
        rawValue: item.value ?? item.answer ?? item.response ?? null,
      })
    }
    return out
  }

  if (isRecord(rawAnswers)) {
    for (const [key, value] of Object.entries(rawAnswers)) {
      const parsedId = sunoQuestionIdSchema.safeParse(key)
      if (!parsedId.success) continue
      if (isRecord(value) && ('value' in value || 'answer' in value)) {
        out.push({
          questionId: parsedId.data,
          label: stringOrNull(value.label ?? value.prompt),
          rawValue: value.value ?? value.answer ?? null,
        })
      } else {
        out.push({
          questionId: parsedId.data,
          label: null,
          rawValue: value,
        })
      }
    }
  }

  return out
}

function extractNestedId(value: unknown): string | null {
  const direct = stringOrNull(value)
  if (direct != null) return direct
  if (isRecord(value)) return stringOrNull(value.id ?? value.ehr_id)
  return null
}

export function parseSunoIntakeSubmission(
  raw: unknown,
  fallbackFormId: string,
): ParseSunoIntakeSubmissionResult {
  if (!isRecord(raw)) {
    return { kind: 'invalid', reason: 'Submission payload is not an object' }
  }

  const sunoSubmissionId = stringOrNull(raw.id ?? raw.submission_id)
  if (!isCompletedSubmission(raw)) {
    return { kind: 'skipped_incomplete', sunoSubmissionId }
  }

  if (sunoSubmissionId == null) {
    return { kind: 'invalid', reason: 'Completed submission missing id' }
  }

  const formIdCandidate = stringOrNull(raw.form_id ?? raw.form) ?? fallbackFormId
  const parsedFormId = sunoFormIdSchema.safeParse(formIdCandidate)
  if (!parsedFormId.success) {
    return { kind: 'invalid', reason: 'Invalid form_id on submission' }
  }

  const originalSubmittedAt = dateOrNull(
    raw.submitted_at ?? raw.completed_at ?? raw.created_at ?? raw.updated_at,
  )
  if (originalSubmittedAt == null) {
    return { kind: 'invalid', reason: 'Submission missing timestamp' }
  }
  const updatedAt = dateOrNull(raw.updated_at ?? raw.modified_at) ?? originalSubmittedAt

  const sunoPatientId = extractNestedId(raw.patient_id ?? raw.patient)
  const sunoAppointmentId = extractNestedId(
    raw.appointment_id ?? raw.appointment ?? raw.visit_id ?? raw.visit,
  )

  return {
    kind: 'completed',
    submission: {
      sunoSubmissionId,
      sunoFormId: parsedFormId.data,
      sunoPatientId,
      sunoAppointmentId,
      originalSubmittedAt,
      updatedAt,
      answers: extractSubmissionAnswers(raw),
    },
  }
}
