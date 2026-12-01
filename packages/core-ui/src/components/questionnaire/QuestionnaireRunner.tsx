import { useMemo, useState } from 'react'
import {
  acceptVisibleAnswers,
  normalizeQuestionnaireSchemaForRender,
  validateQuestionnaireAnswers,
} from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { FieldGroup, FieldLegend, FieldSet } from '@quiver/core-ui/components/ui/field'
import { QuestionField } from './QuestionField.js'
import { QuestionnaireAttribution } from './QuestionnaireAttribution.js'
import type { QuestionnaireRunnerProps } from './types.js'

export function QuestionnaireRunner({
  schema,
  title,
  answers,
  onChange,
  onSave,
  onSubmit,
  mode = 'fill',
  saving = false,
  submitting = false,
  errors: externalErrors,
  readOnly = false,
  consentPresentations,
  signaturePresentations,
  consentCopyText,
}: QuestionnaireRunnerProps) {
  const [sectionIndex, setSectionIndex] = useState(0)
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({})

  const renderState = useMemo(() => normalizeQuestionnaireSchemaForRender(schema), [schema])
  const safeSchema = renderState.status === 'schema' ? renderState.schema : null

  const sections = useMemo(
    () => [...(safeSchema?.sections ?? [])].sort((a, b) => a.order - b.order),
    [safeSchema],
  )
  const currentSection = sections[sectionIndex]
  const accepted = useMemo(
    () => (safeSchema == null ? null : acceptVisibleAnswers(safeSchema, answers)),
    [safeSchema, answers],
  )
  const visible = useMemo(() => accepted?.questions ?? [], [accepted])
  const sectionQuestions = useMemo(
    () =>
      visible.filter((q) => q.sectionId === currentSection?.id).sort((a, b) => a.order - b.order),
    [visible, currentSection?.id],
  )

  const errors =
    externalErrors != null && Object.keys(externalErrors).length > 0 ? externalErrors : localErrors
  const isLastSection = sectionIndex >= sections.length - 1

  function ownerQuestionId(path: string): string {
    const dot = path.indexOf('.')
    return dot < 0 ? path : path.slice(0, dot)
  }

  function jumpToFirstError(errorMap: Record<string, string>) {
    const firstErrorId = Object.keys(errorMap)[0]
    if (firstErrorId == null) return
    const question = safeSchema?.questions.find((q) => q.id === ownerQuestionId(firstErrorId))
    if (question == null) return
    const idx = sections.findIndex((s) => s.id === question.sectionId)
    if (idx >= 0) setSectionIndex(idx)
  }

  function validateSection(sectionId: string): Record<string, string> {
    if (safeSchema == null) return {}
    const result = validateQuestionnaireAnswers(safeSchema, answers)
    if (result.ok) return {}
    const map: Record<string, string> = {}
    const sectionIds = new Set(visible.filter((q) => q.sectionId === sectionId).map((q) => q.id))
    for (const e of result.errors) {
      if (sectionIds.has(ownerQuestionId(e.questionId))) map[e.questionId] = e.message
    }
    return map
  }

  function writeAnswers(next: Record<string, unknown>, touched: readonly string[]) {
    onChange(next)
    if (touched.some((path) => localErrors[path] != null)) {
      setLocalErrors((prev) => {
        const cleared = { ...prev }
        for (const path of touched) delete cleared[path]
        return cleared
      })
    }
  }

  function updateAnswer(path: string, value: unknown) {
    const next = { ...answers }
    if (value === undefined) delete next[path]
    else next[path] = value
    writeAnswers(next, [path])
  }

  function applyAnswers(patch: Record<string, unknown>) {
    const next = { ...answers }
    for (const [path, value] of Object.entries(patch)) {
      if (value === undefined) delete next[path]
      else next[path] = value
    }
    writeAnswers(next, Object.keys(patch))
  }

  async function handleSubmit() {
    if (safeSchema == null) return
    const result = validateQuestionnaireAnswers(safeSchema, answers)
    if (!result.ok) {
      const map: Record<string, string> = {}
      for (const e of result.errors) map[e.questionId] = e.message
      setLocalErrors(map)
      jumpToFirstError(map)
      return
    }
    setLocalErrors({})
    await onSubmit?.()
  }

  function handleNextSection() {
    if (currentSection == null) return
    const sectionErrors = validateSection(currentSection.id)
    if (Object.keys(sectionErrors).length > 0) {
      setLocalErrors((prev) => ({ ...prev, ...sectionErrors }))
      return
    }
    setSectionIndex((i) => i + 1)
  }

  if (renderState.status === 'update-required') {
    return (
      <p className="text-muted-foreground text-sm" role="status">
        This form needs an update — please refresh
      </p>
    )
  }

  if (currentSection == null || safeSchema == null) {
    return <p className="text-muted-foreground text-sm">No sections in questionnaire.</p>
  }

  if (safeSchema.questions.length === 0) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
        {title != null && <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>}
        <p className="text-muted-foreground text-sm">
          This questionnaire has no questions yet (placeholder or empty definition).
        </p>
        <QuestionnaireAttribution attribution={safeSchema.attribution} />
      </div>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <header>
        {title != null && <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>}
        {mode === 'test' && (
          <p className="text-muted-foreground mt-1 text-sm">
            Test mode — responses are flagged and segregated from real data.
          </p>
        )}
      </header>

      {Object.keys(errors).length > 0 && (
        <p className="text-destructive text-sm" role="alert">
          Please fix the highlighted questions before continuing.
        </p>
      )}

      <FieldSet>
        <FieldLegend>{currentSection.title}</FieldLegend>
        {currentSection.description != null && (
          <p className="text-muted-foreground text-sm">{currentSection.description}</p>
        )}
        <FieldGroup>
          {sectionQuestions.map((q) => (
            <QuestionField
              key={q.id}
              question={q}
              value={answers[q.id]}
              answers={answers}
              accepted={accepted?.answers}
              onChange={(v) => updateAnswer(q.id, v)}
              onAnswer={updateAnswer}
              onApplyAnswers={applyAnswers}
              errors={errors}
              error={errors[q.id]}
              readOnly={readOnly}
              scaleDefinitions={safeSchema.scaleDefinitions}
              presentation={
                q.type === 'signature'
                  ? {
                      title: q.prompt,
                      summary: '',
                      body: '',
                      documents: Object.values(signaturePresentations?.[q.id] ?? {}),
                    }
                  : consentPresentations?.[q.id]
              }
            />
          ))}
        </FieldGroup>
      </FieldSet>

      <div className="flex items-center justify-between gap-3 border-t pt-4">
        <div className="text-muted-foreground text-sm">
          Section {sectionIndex + 1} of {sections.length}
        </div>
        <div className="flex gap-2">
          {sectionIndex > 0 && (
            <Button type="button" variant="outline" onClick={() => setSectionIndex((i) => i - 1)}>
              Previous
            </Button>
          )}
          {onSave != null && !readOnly && (
            <Button type="button" variant="outline" disabled={saving} onClick={() => void onSave()}>
              {saving ? 'Saving…' : 'Save draft'}
            </Button>
          )}
          {!isLastSection ? (
            <Button type="button" onClick={handleNextSection}>
              Next
            </Button>
          ) : (
            onSubmit != null &&
            !readOnly && (
              <Button type="button" disabled={submitting} onClick={() => void handleSubmit()}>
                {submitting ? 'Submitting…' : 'Submit'}
              </Button>
            )
          )}
        </div>
      </div>

      {consentCopyText != null && consentCopyText.length > 0 && (
        <a
          href={`data:text/plain;charset=utf-8,${encodeURIComponent(consentCopyText)}`}
          download="consent.txt"
        >
          Download your copy
        </a>
      )}
      <QuestionnaireAttribution attribution={safeSchema.attribution} />
    </div>
  )
}

export type { QuestionnaireRunnerProps, QuestionnaireRunnerMode } from './types.js'
