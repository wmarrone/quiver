import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { isConsentQuestion, type Question, type QuestionnaireSchema } from '@quiver/types'
import { staffAnswerRows } from './answerRows'
import { formatStaffAnswer } from './formatAnswer'
import { useQuestionnaireDetail, useQuestionnaireResponse } from '@/hooks/useQuestionnaires'
import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { canAccessFeature } from '@/lib/featureAccess'
import { useApiClient } from '@/providers/ApiClientProvider'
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

function signatureReviewLocked(
  attestations: ReadonlyArray<{
    questionId: string
    kind: string
    attestedAt: string
    mismatch: boolean
  }>,
): boolean {
  const latest = new Map<string, (typeof attestations)[number]>()
  for (const row of attestations) {
    if (row.kind !== 'signature') {
      if (row.mismatch) return true
      continue
    }
    const current = latest.get(row.questionId)
    if (current == null || current.attestedAt < row.attestedAt) latest.set(row.questionId, row)
  }
  for (const row of latest.values()) {
    if (row.mismatch) return true
  }
  return false
}

function reviewReasonLabel(reason: string): string {
  if (reason === 'verify_authority') return 'Verify authority'
  if (reason === 'obtain_at_visit') return 'Obtain at visit'
  if (reason === 'age_unknown') return 'Age unknown'
  return reason
}

export default function AdminQuestionnaireResponseDetailRoute() {
  const { slug = '', responseId: responseIdParam = '' } = useParams()
  const responseId = parseInt(responseIdParam, 10)

  const { data: response, isLoading, error } = useQuestionnaireResponse(responseId)
  // The response is pinned to a specific definition version; load that version's
  // schema so answers map to the prompts the respondent actually saw.
  const { data: questionnaire } = useQuestionnaireDetail(slug, response?.definitionVersion ?? 0)
  const [showRaw, setShowRaw] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const client = useApiClient()
  const queryClient = useQueryClient()
  const features = useFeatureAccessQuery()
  const canCopy = canAccessFeature(features.data, 'intake.consent')
  const canWithdraw = canAccessFeature(features.data, 'consent.withdraw')
  const canReview = canAccessFeature(features.data, 'intake.signature')
  const consentDecisions = response?.consentDecisions ?? []

  const byId = questionsById(questionnaire?.schema)
  const orderedQuestions = questionnaire?.schema?.questions
    ? [...questionnaire.schema.questions].sort((a, b) => a.order - b.order)
    : []

  return (
    <div className="flex w-full flex-col gap-6">
      <div data-slug={slug}>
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
        {response != null && (
          <p className="text-muted-foreground mt-2 text-sm">
            Submitted: {response.submittedAt ?? '—'} · Updated: {response.updatedAt}
          </p>
        )}
      </div>

      {isLoading && <p className="text-muted-foreground text-sm">Loading…</p>}
      {error != null && <p className="text-destructive text-sm">Unable to load this response.</p>}
      {actionError != null && <p className="text-destructive text-sm">{actionError}</p>}
      {canReview && response?.signature != null && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-medium">Signature</h2>
          {response.signature.attestations.length === 0 &&
          response.signature.reviews.length === 0 ? (
            <p className="text-muted-foreground text-sm">No signature record.</p>
          ) : null}
          {response.signature.attestations.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-1/2">Signature</TableHead>
                  <TableHead>Detail</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {response.signature.attestations.map((row) => (
                  <TableRow key={row.slug}>
                    <TableCell>
                      <span className="font-medium">
                        {row.isProxy ? 'Signed by a proxy' : 'Signed'}
                        {row.typedName != null ? `: ${row.typedName}` : ''}
                      </span>
                    </TableCell>
                    <TableCell>
                      {row.mismatch
                        ? 'Signature record does not match the stored answers.'
                        : row.deviceClass}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
          {response.signature.reviews
            .filter((review) => review.status === 'open')
            .map((review) => {
              const mismatch = signatureReviewLocked(response.signature?.attestations ?? [])
              if (mismatch) return null
              return (
                <div key={review.slug} className="flex items-center gap-2">
                  <span className="text-sm">{reviewReasonLabel(review.reason)}</span>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setActionError(null)
                      void client.attestationReviews
                        .resolve(review.slug, 'verified')
                        .then(() =>
                          queryClient.invalidateQueries({
                            queryKey: ['questionnaires', 'responses', responseId],
                          }),
                        )
                        .catch((err: unknown) => {
                          setActionError(
                            err instanceof Error ? err.message : 'Unable to record the review',
                          )
                        })
                    }}
                  >
                    Verified
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setActionError(null)
                      void client.attestationReviews
                        .resolve(review.slug, 'not_verified')
                        .then(() =>
                          queryClient.invalidateQueries({
                            queryKey: ['questionnaires', 'responses', responseId],
                          }),
                        )
                        .catch((err: unknown) => {
                          setActionError(
                            err instanceof Error ? err.message : 'Unable to record the review',
                          )
                        })
                    }}
                  >
                    Not verified
                  </Button>
                </div>
              )
            })}
        </section>
      )}
      {response?.assignmentSlug != null &&
        response.itemId != null &&
        consentDecisions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {canCopy && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  void client.consentDocuments
                    .copy(response.assignmentSlug!, response.itemId!)
                    .then((text) => {
                      const blob = new Blob([text], { type: 'text/plain' })
                      const url = URL.createObjectURL(blob)
                      const link = document.createElement('a')
                      link.href = url
                      link.download = 'consent.txt'
                      link.click()
                      URL.revokeObjectURL(url)
                    })
                    .catch((err: unknown) => {
                      setActionError(
                        err instanceof Error ? err.message : 'Unable to download the copy',
                      )
                    })
                }}
              >
                Download consent copy
              </Button>
            )}
            {orderedQuestions
              .filter((question) => isConsentQuestion(question))
              .map((question) => {
                const record = consentDecisions.find((row) => row.questionId === question.id)
                if (record?.withdrawnAt != null) {
                  return (
                    <span key={question.id} className="text-muted-foreground text-sm">
                      Withdrawn on {record.withdrawnAt.slice(0, 10)}
                    </span>
                  )
                }
                if (!canWithdraw || record == null || !record.withdrawable) return null
                return (
                  <Button
                    key={question.id}
                    type="button"
                    variant="outline"
                    onClick={() => {
                      void client.consentDocuments
                        .withdraw(response.assignmentSlug!, response.itemId!, question.id)
                        .catch((err: unknown) => {
                          setActionError(err instanceof Error ? err.message : 'Unable to withdraw')
                        })
                    }}
                  >
                    Withdraw {question.prompt}
                  </Button>
                )
              })}
          </div>
        )}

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
                  ? orderedQuestions.flatMap((q) =>
                      staffAnswerRows(
                        q,
                        response.answers,
                        questionnaire?.schema?.scaleDefinitions,
                      ).map((row) => (
                        <TableRow key={row.key}>
                          <TableCell>
                            <span className="font-medium">{row.prompt}</span>
                            <span className="text-muted-foreground ml-2 font-mono text-xs">
                              {row.key}
                            </span>
                          </TableCell>
                          <TableCell>{row.text}</TableCell>
                        </TableRow>
                      )),
                    )
                  : Object.entries(response.answers).map(([qid, value]) => (
                      <TableRow key={qid}>
                        <TableCell className="font-mono text-xs">{qid}</TableCell>
                        <TableCell>{formatStaffAnswer(byId.get(qid), value)}</TableCell>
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
