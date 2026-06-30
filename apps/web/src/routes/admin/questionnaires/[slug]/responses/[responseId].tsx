import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { Question, QuestionnaireSchema } from '@quiver/types'
import { useQuestionnaireDetail, useQuestionnaireResponse } from '@/hooks/useQuestionnaires'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { JsonCodeBlock } from '@quiver/core-ui/components/json-code-block'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'

function questionsById(schema: QuestionnaireSchema | undefined): Map<string, Question> {
  if (schema == null) return new Map()
  return new Map(schema.questions.map((q) => [q.id, q]))
}

function formatAnswer(question: Question | undefined, value: unknown): string {
  if (value === undefined || value === null || value === '') return '—'

  if (question != null && (question.type === 'single_select' || question.type === 'multi_select')) {
    const labelByCode = new Map(question.options.map((o) => [o.code, o.label]))
    if (Array.isArray(value)) {
      if (value.length === 0) return '—'
      return value.map((code) => labelByCode.get(String(code)) ?? String(code)).join(', ')
    }
    return labelByCode.get(String(value)) ?? String(value)
  }

  if (question != null && question.type === 'boolean' && typeof value === 'boolean') {
    return value ? question.trueLabel : question.falseLabel
  }

  if (Array.isArray(value)) return value.map((v) => String(v)).join(', ')
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

export default function AdminQuestionnaireResponseDetailRoute() {
  const { slug = '', responseId: responseIdParam = '' } = useParams()
  const responseId = parseInt(responseIdParam, 10)

  const { data: response, isLoading, error } = useQuestionnaireResponse(responseId)
  // The response is pinned to a specific definition version; load that version's
  // schema so answers map to the prompts the respondent actually saw.
  const { data: questionnaire } = useQuestionnaireDetail(slug, response?.definitionVersion ?? 0)
  const [showRaw, setShowRaw] = useState(false)

  const byId = questionsById(questionnaire?.schema)
  const orderedQuestions = questionnaire?.schema?.questions
    ? [...questionnaire.schema.questions].sort((a, b) => a.order - b.order)
    : []

  return (
    <div className="flex w-full flex-col gap-6">
      <div>
        <Link
          to={`/admin/questionnaires/${slug}/responses`}
          className="text-muted-foreground text-sm hover:underline"
        >
          ← Responses
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            {response?.definitionTitle ?? questionnaire?.title ?? 'Response'} — #{responseId}
          </h1>
          {response != null && (
            <>
              <Badge variant="outline">v{response.definitionVersion}</Badge>
              <Badge>{response.status}</Badge>
              {response.isTest && <Badge variant="secondary">test</Badge>}
            </>
          )}
        </div>
        <p className="text-muted-foreground mt-1 font-mono text-xs">{slug}</p>
        {response != null && (
          <p className="text-muted-foreground mt-2 text-sm">
            Submitted: {response.submittedAt ?? '—'} · Updated: {response.updatedAt}
          </p>
        )}
      </div>

      {isLoading && <p className="text-muted-foreground text-sm">Loading…</p>}
      {error != null && <p className="text-destructive text-sm">Unable to load this response.</p>}

      {response != null && (
        <>
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-medium">Answers</h2>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-1/2">Question</TableHead>
                  <TableHead>Answer</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orderedQuestions.length > 0
                  ? orderedQuestions.map((q) => (
                      <TableRow key={q.id}>
                        <TableCell>
                          <span className="font-medium">{q.prompt}</span>
                          <span className="text-muted-foreground ml-2 font-mono text-xs">
                            {q.id}
                          </span>
                        </TableCell>
                        <TableCell>{formatAnswer(q, response.answers[q.id])}</TableCell>
                      </TableRow>
                    ))
                  : Object.entries(response.answers).map(([qid, value]) => (
                      <TableRow key={qid}>
                        <TableCell className="font-mono text-xs">{qid}</TableCell>
                        <TableCell>{formatAnswer(byId.get(qid), value)}</TableCell>
                      </TableRow>
                    ))}
              </TableBody>
            </Table>
          </section>

          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-medium">Computed scores</h2>
            {response.scores == null || response.scores.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                No scores computed for this questionnaire.
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                {response.scores.map((score, i) => {
                  const provenance = response.scoringProvenance?.[i]
                  return (
                    <div key={score.name} className="bg-muted/40 rounded-lg p-4">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="font-mono text-sm font-medium">{score.name}</span>
                        <span className="text-2xl font-semibold tabular-nums">{score.value}</span>
                        {score.band != null && <Badge variant="outline">{score.band}</Badge>}
                      </div>
                      {score.subscales != null && Object.keys(score.subscales).length > 0 && (
                        <ul className="text-muted-foreground mt-2 space-y-1 text-sm">
                          {Object.entries(score.subscales).map(([name, value]) => (
                            <li key={name}>
                              <span className="font-mono">{name}</span>: {value}
                            </li>
                          ))}
                        </ul>
                      )}
                      {provenance != null && (
                        <p className="text-muted-foreground mt-2 font-mono text-xs">
                          {provenance.kind === 'declarative'
                            ? `declarative · ${provenance.algorithmName} · ${provenance.configHash}`
                            : `module · ${provenance.moduleName}@${provenance.moduleVersion}`}
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          <section className="flex flex-col gap-2">
            <Button variant="ghost" className="self-start" onClick={() => setShowRaw((v) => !v)}>
              {showRaw ? 'Hide raw JSON' : 'View raw JSON'}
            </Button>
            {showRaw && (
              <JsonCodeBlock
                value={{
                  answers: response.answers,
                  scores: response.scores,
                  scoringProvenance: response.scoringProvenance,
                }}
              />
            )}
          </section>
        </>
      )}
    </div>
  )
}
