import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import type { WorkflowDeliveryApp } from '@quiver/types'
import {
  useCreateTestAssignment,
  useDeprecateQuestionnaire,
  usePublishQuestionnaire,
  useQuestionnaireDetail,
  useSubmitTestQuestionnaire,
} from '@/hooks/useQuestionnaires'
import { QuestionnaireRunner, getCustomRenderer } from '@quiver/core-ui/components/questionnaire'
import type { QuestionnaireResult } from '@quiver/core-ui/components/questionnaire'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { JsonCodeBlock } from '@quiver/core-ui/components/json-code-block'
import { GuestTestLinkDialog } from '@/components/admin/questionnaires/GuestTestLinkDialog'
import type { CreateTestAssignmentResponse } from '@quiver/types'

export default function AdminQuestionnaireDetailRoute() {
  const { slug = '', version: versionParam = '1' } = useParams()
  const version = parseInt(versionParam, 10)
  const { data, isLoading } = useQuestionnaireDetail(slug, version)
  const publish = usePublishQuestionnaire()
  const deprecate = useDeprecateQuestionnaire()
  const submitTest = useSubmitTestQuestionnaire(slug, version)
  const createTestAssignment = useCreateTestAssignment()
  const [answers, setAnswers] = useState<Record<string, unknown>>({})
  const [showSchema, setShowSchema] = useState(false)
  const [lastScores, setLastScores] = useState<Array<{
    name: string
    value: number
    band?: string
  }> | null>(null)
  const [result, setResult] = useState<QuestionnaireResult | null>(null)
  const [guestTestSurface, setGuestTestSurface] = useState<WorkflowDeliveryApp>('apex')
  const [guestTestLinkDialog, setGuestTestLinkDialog] = useState<{
    open: boolean
    result: CreateTestAssignmentResponse | null
  }>({ open: false, result: null })

  if (isLoading || data == null) {
    return <p className="text-muted-foreground text-sm">Loading questionnaire…</p>
  }

  const CustomRenderer = getCustomRenderer(slug)
  const Renderer = CustomRenderer ?? QuestionnaireRunner
  const isAssignable = data.isAssignable !== false
  const isTestable = (data.status === 'draft' || data.status === 'published') && isAssignable

  return (
    <div className="flex w-full flex-col gap-8">
      <div className="flex flex-col gap-2">
        <Link to="/admin/questionnaires" className="text-muted-foreground text-sm hover:underline">
          ← Catalog
        </Link>
        <div className="flex flex-wrap items-center gap-2" data-slug={data.slug}>
          <h1 className="text-2xl font-semibold tracking-tight">{data.title}</h1>
          <Badge>{data.status}</Badge>
          <Badge variant="outline">v{data.version}</Badge>
          {data.isPhi && <Badge variant="destructive">PHI</Badge>}
          {!isAssignable && <Badge variant="secondary">Render-only (not assignable)</Badge>}
        </div>
        {!isAssignable && (
          <p className="text-muted-foreground text-sm">
            This definition is a read-only render template and cannot be assigned or sent via guest
            links or kiosk.
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {data.status === 'draft' && (
          <Button
            disabled={publish.isPending}
            onClick={() =>
              publish.mutate(slug, {
                onSuccess: () => toast.success('Published'),
                onError: () => toast.error('Publish failed'),
              })
            }
          >
            Publish
          </Button>
        )}
        {data.status === 'published' && (
          <Button
            variant="outline"
            disabled={deprecate.isPending}
            onClick={() =>
              deprecate.mutate(
                { slug, version },
                {
                  onSuccess: () => toast.success('Deprecated'),
                  onError: () => toast.error('Deprecate failed'),
                },
              )
            }
          >
            Deprecate
          </Button>
        )}
        <Button variant="ghost" onClick={() => setShowSchema((v) => !v)}>
          {showSchema ? 'Hide schema' : 'View schema JSON'}
        </Button>
        {isTestable && (
          <>
            <label className="text-muted-foreground flex items-center gap-2 text-sm">
              Guest app
              <Select
                value={guestTestSurface}
                onValueChange={(v) => setGuestTestSurface(v as WorkflowDeliveryApp)}
              >
                <SelectTrigger size="sm" className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="apex">Arrow Apex</SelectItem>
                  <SelectItem value="care">Arrow Care</SelectItem>
                </SelectContent>
              </Select>
            </label>
            <Button
              variant="secondary"
              disabled={createTestAssignment.isPending}
              onClick={() =>
                createTestAssignment.mutate(
                  { definitionSlug: slug, definitionVersion: version, surface: guestTestSurface },
                  {
                    onSuccess: (res) => {
                      setGuestTestLinkDialog({ open: true, result: res })
                    },
                    onError: () => toast.error('Failed to create test assignment'),
                  },
                )
              }
            >
              Create guest test link
            </Button>
          </>
        )}
      </div>

      {showSchema && <JsonCodeBlock value={data.schema} />}

      {data.schema.attribution != null && (
        <section className="bg-muted/40 rounded-lg p-4">
          <h2 className="mb-2 text-sm font-medium">Attribution & licensing</h2>
          <p className="text-muted-foreground text-sm">{data.schema.attribution.shortText}</p>
          {data.schema.attribution.fullText != null && (
            <p className="text-muted-foreground mt-2 text-xs">
              Full text is available to respondents via &quot;Full attribution & licensing&quot; in
              the questionnaire footer.
            </p>
          )}
        </section>
      )}

      {isTestable && (
        <section className="border-t pt-8">
          {data.status === 'draft' && (
            <p className="text-muted-foreground mb-4 rounded-lg border border-dashed px-4 py-3 text-sm">
              Draft — test mode only. Publish before assigning to real patient packets.
            </p>
          )}
          <h2 className="mb-4 text-lg font-medium">Test runner</h2>
          <Renderer
            schema={data.schema}
            title={data.title}
            answers={answers}
            result={result}
            onChange={setAnswers}
            mode="test"
            submitting={submitTest.isPending}
            consentPresentations={data.consent}
            signaturePresentations={data.signature}
            onSubmit={async () =>
              new Promise((resolve, reject) => {
                const consentSeen =
                  data.consent == null
                    ? undefined
                    : Object.fromEntries(
                        Object.entries(data.consent).map(([questionId, item]) => [
                          questionId,
                          { version: item.versionNumber, contentHash: item.contentHash },
                        ]),
                      )
                submitTest.mutate(
                  { answers, ...(consentSeen != null ? { consentSeen } : {}) },
                  {
                    onSuccess: (res) => {
                      setLastScores(res.scores)
                      if (res.scores.length > 0) {
                        setResult({ scores: res.scores })
                      }
                      toast.success(`Test response saved (#${res.responseId})`)
                      resolve({ scores: res.scores })
                    },
                    onError: () => {
                      toast.error('Submit failed — check validation')
                      reject(new Error('Submit failed'))
                    },
                  },
                )
              })
            }
          />
          {CustomRenderer == null && lastScores != null && lastScores.length > 0 && (
            <div className="bg-muted/40 mt-4 rounded-lg p-4">
              <h3 className="mb-2 text-sm font-medium">Computed scores</h3>
              <ul className="space-y-1 text-sm">
                {lastScores.map((s) => (
                  <li key={s.name}>
                    <span className="font-mono">{s.name}</span>: {s.value}
                    {s.band != null ? ` (${s.band})` : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {guestTestLinkDialog.result != null && (
        <GuestTestLinkDialog
          open={guestTestLinkDialog.open}
          guestApp={guestTestSurface}
          assignmentSlug={guestTestLinkDialog.result.assignmentSlug}
          devLinkUrl={guestTestLinkDialog.result.devLinkUrl}
          onOpenChange={(open) =>
            setGuestTestLinkDialog((prev) => ({ ...prev, open, result: open ? prev.result : null }))
          }
        />
      )}
    </div>
  )
}
