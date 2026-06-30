import { useEffect, useMemo, useState } from 'react'
import { MINI_COG_WORD_LISTS, validateQuestionnaireAnswers } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent } from '@quiver/core-ui/components/ui/card'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Progress } from '@quiver/core-ui/components/ui/progress'
import { Textarea } from '@quiver/core-ui/components/ui/textarea'
import { cn } from '@quiver/core-ui/lib/utils'
import type { QuestionnaireRunnerProps, QuestionnaireResult } from '../../types.js'
import { QuestionnaireAttribution } from '../../QuestionnaireAttribution.js'
import {
  MINI_COG_CLOCK_HANDS_SCRIPT,
  MINI_COG_CLOCK_NUMBER_SCRIPT,
  MINI_COG_CLOCK_RUBRIC,
  MINI_COG_RECALL_SCRIPT,
  MINI_COG_REGISTRATION_SCRIPT,
} from './miniCogContent.js'
import {
  computeMiniCogPreviewTotal,
  MiniCogResultsView,
  WordListDisplay,
} from './MiniCogResultsView.js'

type Phase = 'welcome' | 'step1' | 'step2' | 'step3' | 'results'

const STEPS: Phase[] = ['step1', 'step2', 'step3']

function stepIndex(phase: Phase): number {
  if (phase === 'step1') return 0
  if (phase === 'step2') return 1
  if (phase === 'step3') return 2
  return -1
}

function RecallToggle({
  label,
  value,
  onChange,
  readOnly,
}: {
  label: string
  value: unknown
  onChange: (v: boolean) => void
  readOnly?: boolean
}) {
  const recalled = value === true
  const notRecalled = value === false
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <span className="text-foreground font-medium">{label}</span>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          variant={recalled ? 'default' : 'outline'}
          disabled={readOnly}
          onClick={() => onChange(true)}
        >
          Recalled
        </Button>
        <Button
          type="button"
          size="sm"
          variant={notRecalled ? 'default' : 'outline'}
          disabled={readOnly}
          onClick={() => onChange(false)}
        >
          Not recalled
        </Button>
      </div>
    </div>
  )
}

export function MiniCogRenderer({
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
  readOnly = false,
}: QuestionnaireRunnerProps) {
  const [phase, setPhase] = useState<Phase>(() =>
    externalResult?.scores != null && externalResult.scores.length > 0 ? 'results' : 'welcome',
  )
  const [localResult, setLocalResult] = useState<QuestionnaireResult | null>(externalResult ?? null)

  useEffect(() => {
    if (externalResult?.scores != null && externalResult.scores.length > 0) {
      setLocalResult(externalResult)
      setPhase('results')
    }
  }, [externalResult])

  const activeResult = localResult ?? externalResult
  const miniCogScore = activeResult?.scores.find((s) => s.name === 'mini_cog_total')

  const wordListVersion =
    typeof answers.word_list_version === 'string' ? answers.word_list_version : undefined
  const words = useMemo(() => {
    if (wordListVersion == null || !(wordListVersion in MINI_COG_WORD_LISTS)) return null
    return MINI_COG_WORD_LISTS[wordListVersion]
  }, [wordListVersion])

  const previewTotal = computeMiniCogPreviewTotal(answers)

  useEffect(() => {
    if (phase.startsWith('step')) window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [phase])

  function patchAnswers(patch: Record<string, unknown>) {
    onChange({ ...answers, ...patch })
  }

  function stepComplete(step: Phase): boolean {
    switch (step) {
      case 'step1':
        return wordListVersion != null
      case 'step2':
        return answers.clock_draw === 'normal' || answers.clock_draw === 'abnormal'
      case 'step3':
        return (
          typeof answers.recall_word_1 === 'boolean' &&
          typeof answers.recall_word_2 === 'boolean' &&
          typeof answers.recall_word_3 === 'boolean'
        )
      default:
        return false
    }
  }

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
    setLocalResult(null)
    setPhase('welcome')
  }

  if (phase === 'results' && miniCogScore != null) {
    return (
      <MiniCogResultsView score={miniCogScore} onRestart={readOnly ? undefined : handleRestart} />
    )
  }

  if (phase === 'welcome') {
    return (
      <div className="mx-auto max-w-2xl px-6 py-16">
        <Card>
          <CardContent className="text-center">
            <h1 className="text-foreground mb-3 text-3xl font-bold">{title ?? 'Mini-Cog'}</h1>
            <p className="text-muted-foreground mb-6 text-lg">
              Clinician-administered cognitive screen (~3 minutes): three-word registration, clock
              drawing, and delayed recall.
            </p>
            <div className="bg-muted text-foreground/80 mb-8 space-y-2 rounded-xl p-5 text-left text-sm">
              <p>
                <strong className="text-foreground">Step 1:</strong> Register three words from a
                numbered list.
              </p>
              <p>
                <strong className="text-foreground">Step 2:</strong> Clock drawing — numbers, then
                hands at 10 past 11.
              </p>
              <p>
                <strong className="text-foreground">Step 3:</strong> Delayed recall without cueing.
              </p>
              <p>
                <strong className="text-foreground">Scoring:</strong> 0–5 total; ≤ 2 suggests
                further evaluation.
              </p>
            </div>
            {!readOnly && (
              <Button size="lg" onClick={() => setPhase('step1')}>
                Begin administration →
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

  const currentStep = stepIndex(phase)
  const progress = currentStep >= 0 ? ((currentStep + 1) / STEPS.length) * 100 : 0

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <div className="mb-6">
        <div className="text-muted-foreground mb-2 flex items-center justify-between text-sm">
          <span>
            Step {currentStep + 1} of {STEPS.length}
          </span>
          <span>Live total: {previewTotal} / 5</span>
        </div>
        <Progress value={progress} />
      </div>

      {phase === 'step1' && (
        <div className="space-y-6">
          <div>
            <h2 className="text-foreground mb-2 text-2xl font-bold">Step 1 — Word registration</h2>
            <p className="text-muted-foreground mb-4 italic">
              &ldquo;{MINI_COG_REGISTRATION_SCRIPT}&rdquo;
            </p>
          </div>
          <Card>
            <CardContent className="space-y-4">
              <p className="text-foreground text-sm font-medium">Select word list version</p>
              <div className="grid gap-2">
                {Object.entries(MINI_COG_WORD_LISTS).map(([version, wordTriplet]) => (
                  <Button
                    key={version}
                    type="button"
                    variant={wordListVersion === version ? 'default' : 'outline'}
                    disabled={readOnly}
                    className="h-auto justify-start whitespace-normal px-4 py-3 text-left"
                    onClick={() => patchAnswers({ word_list_version: version })}
                  >
                    <span className="font-semibold">Version {version}:</span>{' '}
                    {wordTriplet.join(', ')}
                  </Button>
                ))}
              </div>
              {wordListVersion != null && (
                <div>
                  <p className="text-muted-foreground mb-2 text-sm">Words to say:</p>
                  <WordListDisplay version={wordListVersion} />
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {phase === 'step2' && (
        <div className="space-y-6">
          <div>
            <h2 className="text-foreground mb-2 text-2xl font-bold">Step 2 — Clock drawing</h2>
            <p className="text-muted-foreground mb-2 italic">
              &ldquo;{MINI_COG_CLOCK_NUMBER_SCRIPT}&rdquo;
            </p>
            <p className="text-muted-foreground mb-4 italic">
              &ldquo;{MINI_COG_CLOCK_HANDS_SCRIPT}&rdquo;
            </p>
            <p className="text-muted-foreground text-sm">{MINI_COG_CLOCK_RUBRIC}</p>
          </div>
          <Card>
            <CardContent className="space-y-4">
              <div className="bg-muted flex aspect-square max-w-xs items-center justify-center rounded-full border-2 border-dashed">
                <span className="text-muted-foreground px-4 text-center text-sm">
                  Preprinted circle — patient draws on paper at visit
                </span>
              </div>
              <p className="text-foreground text-sm font-medium">Clock score</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant={answers.clock_draw === 'normal' ? 'default' : 'outline'}
                  disabled={readOnly}
                  onClick={() => patchAnswers({ clock_draw: 'normal' })}
                >
                  Normal clock (2 pts)
                </Button>
                <Button
                  type="button"
                  variant={answers.clock_draw === 'abnormal' ? 'default' : 'outline'}
                  disabled={readOnly}
                  onClick={() => patchAnswers({ clock_draw: 'abnormal' })}
                >
                  Abnormal / refusal (0 pts)
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {phase === 'step3' && (
        <div className="space-y-6">
          <div>
            <h2 className="text-foreground mb-2 text-2xl font-bold">Step 3 — Delayed recall</h2>
            <p className="text-muted-foreground mb-4 italic">
              &ldquo;{MINI_COG_RECALL_SCRIPT}&rdquo;
            </p>
            {words != null && (
              <p className="text-muted-foreground text-sm">
                Expected words (Version {wordListVersion}): {words.join(', ')}
              </p>
            )}
          </div>
          <Card>
            <CardContent className="space-y-4">
              {words != null ? (
                words.map((word, i) => (
                  <RecallToggle
                    key={word}
                    label={word}
                    value={answers[`recall_word_${i + 1}`]}
                    readOnly={readOnly}
                    onChange={(v) => patchAnswers({ [`recall_word_${i + 1}`]: v })}
                  />
                ))
              ) : (
                <p className="text-destructive text-sm">
                  Word list version missing — return to Step 1.
                </p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-2">
              <Label htmlFor="mini-cog-notes">Clinician notes (optional)</Label>
              <Textarea
                id="mini-cog-notes"
                value={typeof answers.notes === 'string' ? answers.notes : ''}
                maxLength={2000}
                disabled={readOnly}
                rows={4}
                placeholder="Administration observations, patient behavior, etc."
                onChange={(e) => patchAnswers({ notes: e.target.value })}
              />
            </CardContent>
          </Card>
        </div>
      )}

      <div className="mt-8 flex items-center justify-between">
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            if (phase === 'step1') setPhase('welcome')
            else if (phase === 'step2') setPhase('step1')
            else if (phase === 'step3') setPhase('step2')
          }}
        >
          ← Back
        </Button>
        <div
          className={cn('text-sm', stepComplete(phase) ? 'text-primary' : 'text-muted-foreground')}
        >
          {stepComplete(phase) ? 'Step complete ✓' : 'Complete this step to continue'}
        </div>
        <div className="flex gap-2">
          {onSave != null && !readOnly && (
            <Button type="button" variant="outline" disabled={saving} onClick={() => void onSave()}>
              {saving ? 'Saving…' : 'Save draft'}
            </Button>
          )}
          {phase !== 'step3' ? (
            <Button
              type="button"
              disabled={!stepComplete(phase)}
              onClick={() => {
                if (phase === 'step1') setPhase('step2')
                else if (phase === 'step2') setPhase('step3')
              }}
            >
              Next →
            </Button>
          ) : (
            onSubmit != null &&
            !readOnly && (
              <Button
                type="button"
                disabled={!stepComplete('step3') || submitting}
                onClick={() => void handleFinalSubmit()}
              >
                {submitting ? 'Submitting…' : 'Submit & score →'}
              </Button>
            )
          )}
        </div>
      </div>

      <QuestionnaireAttribution attribution={schema.attribution} />
    </div>
  )
}
