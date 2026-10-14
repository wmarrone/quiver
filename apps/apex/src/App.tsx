import { useEffect, useState } from 'react'
import { Link, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { GuestApiError, createMarketingGuestApi } from '@quiver/api-client'
import type { GuestPacketResponse, QuestionnaireSchema } from '@quiver/types'
import { getCustomRenderer, QuestionnaireRunner } from '@quiver/core-ui/components/questionnaire'
import type { QuestionnaireResult } from '@quiver/core-ui/components/questionnaire'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@quiver/core-ui/components/ui/empty'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@quiver/core-ui/components/ui/item'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { CheckIcon } from 'lucide-react'
import { GuestVerifyForm } from './GuestVerifyForm'
import { guestApi } from './guestApi'

const marketingGuestApi = createMarketingGuestApi({
  baseUrl: import.meta.env.VITE_API_BASE_URL ?? '',
})

function statusBadgeVariant(status: string): 'success' | 'info' | 'outline' | 'secondary' {
  if (status === 'submitted' || status === 'completed') return 'success'
  if (status === 'in_progress' || status === 'started') return 'info'
  return 'outline'
}

function LoadingState() {
  return (
    <div className="text-muted-foreground flex items-center gap-2 p-8 text-sm">
      <Spinner className="size-4" />
      Loading…
    </div>
  )
}

function HomePage() {
  return (
    <main className="mx-auto max-w-lg p-8">
      <h1 className="text-h1">Arrow Apex</h1>
      <p className="text-muted-foreground mt-2 text-sm">
        Consulting guest intake. Open a magic link from your assignment email, or use a test handoff
        URL from the platform catalog.
      </p>
    </main>
  )
}

function ClaimPage() {
  const { assignmentSlug = '' } = useParams()
  const [params] = useSearchParams()
  const token = params.get('t') ?? ''
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)

  async function claim() {
    if (token.length === 0) {
      setError('Missing access token (?t=…) in URL')
      return
    }
    try {
      await guestApi.claim({ token })
      navigate(`/g/${assignmentSlug}/packet`, { replace: true })
    } catch {
      setError('This link is invalid, expired, or no longer available.')
    }
  }

  return (
    <main className="mx-auto max-w-lg space-y-4 p-8">
      <h1 className="text-h2">Start your intake</h1>
      <p className="text-muted-foreground text-sm">Assignment: {assignmentSlug}</p>
      {error != null && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Button onClick={() => void claim()}>Continue</Button>
    </main>
  )
}

function CompletedPacket({ packet }: { packet: GuestPacketResponse }) {
  return (
    <main className="mx-auto max-w-lg space-y-6 p-8">
      <Empty className="border-0 p-0">
        <EmptyHeader>
          <EmptyMedia variant="icon" className="bg-success-tint text-success-foreground size-12">
            <CheckIcon className="size-6" />
          </EmptyMedia>
          <EmptyTitle className="text-h1">All done — thank you</EmptyTitle>
          <EmptyDescription>
            {packet.recipientName != null ? `${packet.recipientName}, your` : 'Your'} forms have
            been submitted. There is nothing more for you to do. You may close this page.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
      <ItemGroup>
        {packet.items.map((item) => (
          <Item key={item.id} variant="outline">
            <ItemContent>
              <ItemTitle>{item.title}</ItemTitle>
            </ItemContent>
            <ItemActions>
              <Badge variant={statusBadgeVariant(item.status)} className="capitalize">
                {item.status}
              </Badge>
            </ItemActions>
          </Item>
        ))}
      </ItemGroup>
    </main>
  )
}

function PacketPage() {
  const { assignmentSlug = '' } = useParams()
  const [packet, setPacket] = useState<GuestPacketResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sessionEnded, setSessionEnded] = useState(false)
  function loadPacket() {
    return guestApi
      .getPacket()
      .then(setPacket)
      .catch((err: unknown) => {
        if (err instanceof GuestApiError && err.status === 401) {
          setSessionEnded(true)
          return
        }
        setError('Unable to load packet')
      })
  }

  useEffect(() => {
    void loadPacket()
  }, [])

  if (sessionEnded) {
    return (
      <main className="mx-auto max-w-lg space-y-4 p-8 text-center">
        <h1 className="text-h1">You're all set</h1>
        <p className="text-muted-foreground text-sm">
          This link is no longer active. If you already submitted your forms, they have been
          received — there is nothing more for you to do.
        </p>
      </main>
    )
  }

  if (error != null) {
    return (
      <div className="p-8">
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      </div>
    )
  }
  if (packet == null) return <LoadingState />

  if (packet.status === 'completed') {
    return <CompletedPacket packet={packet} />
  }

  const needsVerify =
    packet.verificationPolicy !== 'none' && packet.items.some((i) => i.gated) && !packet.verified

  return (
    <main className="mx-auto max-w-lg space-y-4 p-8">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-h2">Your forms</h1>
          <p className="text-muted-foreground text-sm">
            {packet.recipientName != null ? `Hello, ${packet.recipientName}` : 'Hello'}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            void guestApi
              .logout()
              .then(() => setSessionEnded(true))
              .catch(() => setSessionEnded(true))
          }}
        >
          End session
        </Button>
      </div>
      {needsVerify ? (
        <GuestVerifyForm
          policy={packet.verificationPolicy}
          onVerified={() => {
            void loadPacket()
          }}
        />
      ) : null}
      <ItemGroup>
        {packet.items.map((item) => (
          <Item key={item.id} variant="outline">
            <ItemContent>
              <ItemTitle>{item.title}</ItemTitle>
              <ItemDescription className="capitalize">{item.status}</ItemDescription>
            </ItemContent>
            <ItemActions>
              {item.gated ? (
                <Button variant="outline" size="sm" disabled>
                  Verify above
                </Button>
              ) : (
                <Button variant="outline" size="sm" asChild>
                  <Link to={`/g/${assignmentSlug}/items/${item.id}`}>
                    {item.status === 'submitted' ? 'View' : 'Open'}
                  </Link>
                </Button>
              )}
            </ItemActions>
          </Item>
        ))}
      </ItemGroup>
    </main>
  )
}

function ItemPage() {
  const { assignmentSlug = '', itemId = '' } = useParams()
  const navigate = useNavigate()
  const id = parseInt(itemId, 10)
  const [answers, setAnswers] = useState<Record<string, unknown>>({})
  const [title, setTitle] = useState('')
  const [slug, setSlug] = useState('')
  const [schema, setSchema] = useState<QuestionnaireSchema | null>(null)
  const [result, setResult] = useState<QuestionnaireResult | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [saveNotice, setSaveNotice] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  useEffect(() => {
    if (Number.isNaN(id)) return
    void guestApi
      .getItem(id)
      .then((detail) => {
        setTitle(detail.definition.title)
        setSlug(detail.definition.slug)
        setSchema(detail.definition.schema)
        setAnswers(detail.answers ?? {})
        setSubmitted(detail.responseStatus === 'submitted')
        if (detail.scores != null && detail.scores.length > 0) {
          setResult({ scores: detail.scores })
        }
      })
      .catch((err: unknown) => {
        if (err instanceof GuestApiError && err.status === 403) {
          setError('Identity verification is required before opening this form.')
          return
        }
        setError('Unable to load form')
      })
      .finally(() => setLoading(false))
  }, [id])

  if (loading) return <LoadingState />
  if (error != null || schema == null) {
    return (
      <div className="p-8">
        <Alert variant="destructive">
          <AlertDescription>{error ?? 'Form unavailable'}</AlertDescription>
        </Alert>
      </div>
    )
  }

  function applyGuestError(err: unknown) {
    if (err instanceof GuestApiError) {
      setFormError(err.message)
      if (err.fieldErrors != null && err.fieldErrors.length > 0) {
        const map: Record<string, string> = {}
        for (const e of err.fieldErrors) map[e.questionId] = e.message
        setFieldErrors(map)
      }
      return
    }
    setFormError('Unable to save your answers. Please try again.')
  }

  const CustomRenderer = getCustomRenderer(slug)
  const Renderer = CustomRenderer ?? QuestionnaireRunner
  const readOnly = submitted && CustomRenderer == null

  return (
    <main className="p-6">
      <Button variant="ghost" size="sm" className="mb-4" asChild>
        <Link to={`/g/${assignmentSlug}/packet`}>← Back to checklist</Link>
      </Button>
      {formError != null && (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}
      {saveNotice != null && (
        <Alert variant="success" className="mb-4">
          <AlertTitle>Saved</AlertTitle>
          <AlertDescription>{saveNotice}</AlertDescription>
        </Alert>
      )}
      <Renderer
        schema={schema}
        title={title}
        answers={answers}
        result={result}
        onChange={(next) => {
          setAnswers(next)
          setFormError(null)
          setSaveNotice(null)
          setFieldErrors({})
        }}
        readOnly={readOnly}
        saving={saving}
        submitting={submitting}
        errors={fieldErrors}
        onSave={
          readOnly
            ? undefined
            : async () => {
                setSaving(true)
                setFormError(null)
                setSaveNotice(null)
                try {
                  await guestApi.saveResponse(id, { answers })
                  setSaveNotice('Draft saved.')
                } catch (err) {
                  applyGuestError(err)
                } finally {
                  setSaving(false)
                }
              }
        }
        onSubmit={
          readOnly
            ? undefined
            : async () => {
                setSubmitting(true)
                setFormError(null)
                setSaveNotice(null)
                setFieldErrors({})
                try {
                  const res = await guestApi.submitItem(id, { answers })
                  if (res.scores.length > 0) {
                    setResult({ scores: res.scores })
                    setSubmitted(true)
                    if (CustomRenderer == null) {
                      navigate(`/g/${assignmentSlug}/packet`, { replace: true })
                    }
                    return { scores: res.scores }
                  }
                  navigate(`/g/${assignmentSlug}/packet`, { replace: true })
                } catch (err) {
                  applyGuestError(err)
                } finally {
                  setSubmitting(false)
                }
              }
        }
      />
    </main>
  )
}

function MarketingDownloadPage() {
  const [phase, setPhase] = useState<'loading' | 'ready' | 'verified' | 'error' | 'empty'>(
    'loading',
  )
  const [message, setMessage] = useState<string | null>(null)
  const [attemptId, setAttemptId] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [sending, setSending] = useState(false)
  const [downloading, setDownloading] = useState(false)

  useEffect(() => {
    const grantSlug = window.location.hash.replace(/^#/, '').trim()
    if (grantSlug.length === 0) {
      setPhase('empty')
      return
    }
    void marketingGuestApi
      .start(grantSlug)
      .then(() => setPhase('ready'))
      .catch(() => {
        setMessage('This link is invalid, expired, or no longer available.')
        setPhase('error')
      })
  }, [])

  if (phase === 'loading') return <LoadingState />
  if (phase === 'empty') {
    return (
      <main className="mx-auto max-w-lg p-8">
        <h1 className="text-h2">Support list</h1>
        <p className="text-muted-foreground mt-2 text-sm">
          Open the link from your invitation email.
        </p>
      </main>
    )
  }
  if (phase === 'error') {
    return (
      <div className="p-8">
        <Alert variant="destructive">
          <AlertDescription>{message ?? 'This link is not available.'}</AlertDescription>
        </Alert>
      </div>
    )
  }

  return (
    <main className="mx-auto max-w-lg space-y-4 p-8">
      <h1 className="text-h2">Download support list</h1>
      <p className="text-muted-foreground text-sm">
        Request a code for the invited email address, then download the file.
      </p>
      {phase === 'ready' ? (
        <div className="space-y-3">
          <Button
            type="button"
            variant="outline"
            disabled={sending}
            onClick={() => {
              setSending(true)
              setMessage(null)
              void marketingGuestApi
                .startEmailOtp()
                .then((result) => {
                  setAttemptId(result.attemptId)
                  if (result.devCode != null) setCode(result.devCode)
                })
                .catch((err: unknown) => {
                  setMessage(err instanceof GuestApiError ? err.message : 'Could not send the code')
                })
                .finally(() => setSending(false))
            }}
          >
            {sending ? 'Sending…' : 'Email me a code'}
          </Button>
          <label className="block text-sm font-medium">
            Email code
            <input
              className="border-input mt-1 w-full rounded-md border px-3 py-2"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="one-time-code"
              inputMode="numeric"
            />
          </label>
          <Button
            type="button"
            disabled={attemptId == null || code.trim().length === 0}
            onClick={() => {
              if (attemptId == null) return
              void marketingGuestApi
                .verify({ attemptId, code: code.trim() })
                .then(() => setPhase('verified'))
                .catch(() => setMessage('That code is not valid.'))
            }}
          >
            Verify
          </Button>
          {message != null && (
            <Alert variant="destructive">
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          )}
        </div>
      ) : (
        <Button
          type="button"
          disabled={downloading}
          onClick={() => {
            setDownloading(true)
            void marketingGuestApi
              .downloadCsv()
              .then(({ filename, csv }) => {
                const blob = new Blob([csv], { type: 'text/csv' })
                const url = URL.createObjectURL(blob)
                const a = document.createElement('a')
                a.href = url
                a.download = filename
                document.body.appendChild(a)
                a.click()
                window.setTimeout(() => {
                  a.remove()
                  URL.revokeObjectURL(url)
                }, 1500)
              })
              .catch(() => setMessage('Download unavailable.'))
              .finally(() => setDownloading(false))
          }}
        >
          {downloading ? 'Downloading…' : 'Download CSV'}
        </Button>
      )}
      {phase === 'verified' && message != null && (
        <Alert variant="destructive">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
    </main>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/m" element={<MarketingDownloadPage />} />
      <Route path="/g/:assignmentSlug" element={<ClaimPage />} />
      <Route path="/g/:assignmentSlug/packet" element={<PacketPage />} />
      <Route path="/g/:assignmentSlug/items/:itemId" element={<ItemPage />} />
    </Routes>
  )
}
