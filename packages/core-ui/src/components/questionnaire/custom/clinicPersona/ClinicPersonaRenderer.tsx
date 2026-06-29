import { useEffect, useMemo, useState } from 'react'
import { validateQuestionnaireAnswers } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent } from '@quiver/core-ui/components/ui/card'
import { Progress } from '@quiver/core-ui/components/ui/progress'
import { cn } from '@quiver/core-ui/lib/utils'
import type { QuestionnaireRunnerProps, QuestionnaireResult } from '../../types.js'
import { QuestionnaireAttribution } from '../../QuestionnaireAttribution.js'
import { LIKERT_LABELS } from './personaContent.js'
import { PersonaResultsView } from './PersonaResultsView.js'

type Phase = 'welcome' | 'section' | 'results'

function LikertQuestion({
  prompt,
  value,
  onChange,
  index,
  error,
  readOnly,
}: {
  prompt: string
  value: unknown
  onChange: (v: string) => void
  index: number
  error?: string
  readOnly?: boolean
}) {
  const selected = typeof value === 'string' ? value : undefined
  return (
    <Card>
      <CardContent>
        <div className="mb-4 flex items-start gap-3">
          <div className="bg-primary/10 text-primary flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold">
            {index}
          </div>
          <p className="text-foreground pt-1 text-base font-medium leading-relaxed">{prompt}</p>
        </div>
        <div className="mb-3 grid grid-cols-5 gap-2">
          {[1, 2, 3, 4, 5].map((v) => (
            <Button
              key={v}
              type="button"
              variant={selected === String(v) ? 'default' : 'outline'}
              disabled={readOnly}
              onClick={() => onChange(String(v))}
              className="h-auto flex-col gap-1 whitespace-normal px-2 py-3"
            >
              <span className="text-xl font-semibold">{v}</span>
              <span className="text-xs leading-tight opacity-80">{LIKERT_LABELS[v - 1]}</span>
            </Button>
          ))}
        </div>
        <Button
          type="button"
          size="sm"
          variant={selected === 'dk' ? 'secondary' : 'ghost'}
          disabled={readOnly}
          onClick={() => onChange('dk')}
        >
          Don&apos;t know / N/A
        </Button>
        {error != null && <p className="text-destructive mt-2 text-sm">{error}</p>}
      </CardContent>
    </Card>
  )
}

export function ClinicPersonaRenderer({
  schema,
  title,
  answers,
  onChange,
  onSave,
  onSubmit,
  result: externalResult,
  mode = 'fill',
  saving = false,
  submitting = false,
  errors = {},
  readOnly = false,
}: QuestionnaireRunnerProps) {
  const sections = useMemo(
    () => [...schema.sections].sort((a, b) => a.order - b.order),
    [schema.sections],
  )
  const questionsBySection = useMemo(() => {
    const map = new Map<string, typeof schema.questions>()
    for (const s of sections) map.set(s.id, [])
    for (const q of [...schema.questions].sort((a, b) => a.order - b.order)) {
      map.get(q.sectionId)?.push(q)
    }
    return map
  }, [schema.questions, sections])

  const [phase, setPhase] = useState<Phase>(() =>
    externalResult?.scores != null && externalResult.scores.length > 0 ? 'results' : 'welcome',
  )
  const [sectionIndex, setSectionIndex] = useState(0)
  const [localResult, setLocalResult] = useState<QuestionnaireResult | null>(externalResult ?? null)

  useEffect(() => {
    if (externalResult?.scores != null && externalResult.scores.length > 0) {
      setLocalResult(externalResult)
      setPhase('results')
    }
  }, [externalResult])

  const activeResult = localResult ?? externalResult
  const clinicScore = activeResult?.scores.find((s) => s.name === 'clinic_persona')
  const currentSection = sections[sectionIndex]
  const sectionQuestions =
    currentSection != null ? (questionsBySection.get(currentSection.id) ?? []) : []
  const globalQuestionOffset =
    sections
      .slice(0, sectionIndex)
      .reduce((n, s) => n + (questionsBySection.get(s.id)?.length ?? 0), 0) + 1

  useEffect(() => {
    if (phase === 'section') window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [sectionIndex, phase])

  function validateCurrentSection(): Record<string, string> {
    const result = validateQuestionnaireAnswers(schema, answers)
    if (result.ok) return {}
    const sectionIds = new Set(sectionQuestions.map((q) => q.id))
    const map: Record<string, string> = {}
    for (const e of result.errors) {
      if (sectionIds.has(e.questionId)) map[e.questionId] = e.message
    }
    return map
  }

  const sectionAnswered = sectionQuestions.every((q) => answers[q.id] != null)

  async function handleFinalSubmit() {
    const result = validateQuestionnaireAnswers(schema, answers)
    if (!result.ok) return
    const submitResult = await onSubmit?.()
    if (submitResult != null && submitResult.scores.length > 0) {
      setLocalResult(submitResult)
      setPhase('results')
    }
  }

  function handleRestart() {
    onChange({})
    setSectionIndex(0)
    setLocalResult(null)
    setPhase('welcome')
  }

  if (phase === 'results' && clinicScore != null) {
    return (
      <PersonaResultsView score={clinicScore} onRestart={readOnly ? undefined : handleRestart} />
    )
  }

  if (phase === 'welcome') {
    return (
      <div className="mx-auto max-w-2xl px-6 py-16">
        <Card>
          <CardContent className="text-center">
            <div className="mb-4 text-5xl">🎧</div>
            <h1 className="text-foreground mb-3 text-3xl font-bold">
              {title ?? 'Audiology Clinic Persona Assessment'}
            </h1>
            <p className="text-muted-foreground mb-6 text-lg">
              A 32-question diagnostic that profiles your clinic&apos;s business and clinical
              approach across six axes — and identifies which of seven clinic personas best matches
              how you actually operate today.
            </p>
            <div className="bg-muted text-foreground/80 mb-8 space-y-2 rounded-xl p-5 text-left text-sm">
              <p>
                <strong className="text-foreground">Be honest.</strong> Rate based on how you
                actually operate today — not how you aspire to.
              </p>
              <p>
                <strong className="text-foreground">Takes about 5–7 minutes.</strong> 7 sections, 32
                questions on a 1–5 scale.
              </p>
              <p>
                <strong className="text-foreground">Don&apos;t overthink it.</strong> Use
                &quot;Don&apos;t know / N/A&quot; sparingly if a question doesn&apos;t apply.
              </p>
            </div>
            {!readOnly && (
              <Button size="lg" onClick={() => setPhase('section')}>
                Begin Assessment →
              </Button>
            )}
            {mode === 'test' && (
              <p className="text-muted-foreground mt-4 text-sm">
                Test mode — responses are flagged and segregated from real data.
              </p>
            )}
          </CardContent>
        </Card>
        <QuestionnaireAttribution attribution={schema.attribution} />
      </div>
    )
  }

  if (currentSection == null) {
    return <p className="text-muted-foreground text-sm">No sections in questionnaire.</p>
  }

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <div className="mb-6">
        <div className="text-muted-foreground mb-2 flex items-center justify-between text-sm">
          <span>
            Section {sectionIndex + 1} of {sections.length}
          </span>
          <span>{sectionQuestions.length} questions</span>
        </div>
        <Progress value={(sectionIndex / sections.length) * 100} />
      </div>

      <div className="mb-6">
        <h2 className="text-foreground mb-1 text-2xl font-bold">{currentSection.title}</h2>
        {currentSection.description != null && (
          <p className="text-muted-foreground">{currentSection.description}</p>
        )}
      </div>

      <div className="mb-8 space-y-4">
        {sectionQuestions.map((q, i) => (
          <LikertQuestion
            key={q.id}
            prompt={q.prompt}
            value={answers[q.id]}
            index={globalQuestionOffset + i}
            error={errors[q.id]}
            readOnly={readOnly}
            onChange={(v) => onChange({ ...answers, [q.id]: v })}
          />
        ))}
      </div>

      <div className="flex items-center justify-between">
        <Button
          type="button"
          variant="ghost"
          disabled={sectionIndex === 0}
          onClick={() => {
            if (sectionIndex === 0) setPhase('welcome')
            else setSectionIndex((i) => i - 1)
          }}
        >
          ← Back
        </Button>
        <div className={cn('text-sm', sectionAnswered ? 'text-primary' : 'text-muted-foreground')}>
          {sectionAnswered
            ? 'All set ✓'
            : `${sectionQuestions.filter((q) => answers[q.id] != null).length} / ${sectionQuestions.length} answered`}
        </div>
        <div className="flex gap-2">
          {onSave != null && !readOnly && (
            <Button type="button" variant="outline" disabled={saving} onClick={() => void onSave()}>
              {saving ? 'Saving…' : 'Save draft'}
            </Button>
          )}
          {sectionIndex < sections.length - 1 ? (
            <Button
              type="button"
              disabled={!sectionAnswered}
              onClick={() => {
                const sectionErrors = validateCurrentSection()
                if (Object.keys(sectionErrors).length > 0) return
                setSectionIndex((i) => i + 1)
              }}
            >
              Next Section →
            </Button>
          ) : (
            onSubmit != null &&
            !readOnly && (
              <Button
                type="button"
                disabled={!sectionAnswered || submitting}
                onClick={() => void handleFinalSubmit()}
              >
                {submitting ? 'Submitting…' : 'See Results →'}
              </Button>
            )
          )}
        </div>
      </div>

      <QuestionnaireAttribution attribution={schema.attribution} />
    </div>
  )
}
