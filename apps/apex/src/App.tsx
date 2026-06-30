import { useEffect, useState } from 'react'
import { Link, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { GuestApiError } from '@quiver/api-client'
import type { GuestPacketResponse, QuestionnaireSchema } from '@quiver/types'
import { getCustomRenderer, QuestionnaireRunner } from '@quiver/core-ui/components/questionnaire'
import type { QuestionnaireResult } from '@quiver/core-ui/components/questionnaire'
import { Button } from '@quiver/core-ui/components/ui/button'
import { guestApi } from './guestApi'

function HomePage() {
  return (
    <main className="mx-auto max-w-2xl p-8">
      <h1 className="text-2xl font-semibold">Arrow Apex</h1>
      <p className="text-muted-foreground mt-2 text-sm">
        Consulting client questionnaires. Open your engagement link or a test handoff URL from the
        platform catalog.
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
    <main className="mx-auto max-w-2xl space-y-4 p-8">
      <h1 className="text-xl font-semibold">Your engagement</h1>
      <p className="text-muted-foreground text-sm">Assignment: {assignmentSlug}</p>
      {error != null && <p className="text-destructive text-sm">{error}</p>}
      <Button onClick={() => void claim()}>Continue</Button>
    </main>
  )
}

function CompletedPacket({ packet }: { packet: GuestPacketResponse }) {
  return (
    <main className="mx-auto max-w-2xl space-y-6 p-8">
      <div className="space-y-2 text-center">
        <div
          className="bg-primary/10 text-primary mx-auto flex h-12 w-12 items-center justify-center rounded-full text-2xl"
          aria-hidden
        >
          ✓
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">All done — thank you</h1>
        <p className="text-muted-foreground text-sm">
          {packet.recipientName}, your questionnaire has been submitted. There is nothing more for
          you to do. You may close this page.
        </p>
      </div>
      <ul className="space-y-2">
        {packet.items.map((item) => (
          <li key={item.id} className="rounded-lg border p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="font-medium">{item.title}</p>
              <span className="text-primary text-sm font-medium capitalize">{item.status}</span>
            </div>
          </li>
        ))}
      </ul>
    </main>
  )
}

function PacketPage() {
  const { assignmentSlug = '' } = useParams()
  const [packet, setPacket] = useState<GuestPacketResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sessionEnded, setSessionEnded] = useState(false)

  useEffect(() => {
    void guestApi
      .getPacket()
      .then(setPacket)
      .catch((err: unknown) => {
        if (err instanceof GuestApiError && err.status === 401) {
          setSessionEnded(true)
          return
        }
        setError('Unable to load packet')
      })
  }, [])

  if (sessionEnded) {
    return (
      <main className="mx-auto max-w-2xl space-y-4 p-8 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">You're all set</h1>
        <p className="text-muted-foreground text-sm">
          This link is no longer active. If you already submitted your questionnaire, it has been
          received — there is nothing more for you to do.
        </p>
      </main>
    )
  }

  if (error != null) return <p className="text-destructive p-8">{error}</p>
  if (packet == null) return <p className="text-muted-foreground p-8 text-sm">Loading…</p>

  if (packet.status === 'completed') {
    return <CompletedPacket packet={packet} />
  }

  return (
    <main className="mx-auto max-w-2xl space-y-4 p-8">
      <h1 className="text-xl font-semibold">Questionnaire checklist</h1>
      <p className="text-muted-foreground text-sm">Hello, {packet.recipientName}</p>
      <ul className="space-y-2">
        {packet.items.map((item) => (
          <li key={item.id} className="rounded-lg border p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="font-medium">{item.title}</p>
                <p className="text-muted-foreground text-xs capitalize">{item.status}</p>
              </div>
              {item.gated ? (
                <Button variant="outline" size="sm" disabled>
                  Verify first
                </Button>
              ) : (
                <Button variant="outline" size="sm" asChild>
                  <Link to={`/g/${assignmentSlug}/items/${item.id}`}>
                    {item.status === 'submitted' ? 'View' : 'Open'}
                  </Link>
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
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

  if (loading) return <p className="text-muted-foreground p-8 text-sm">Loading…</p>
  if (error != null || schema == null) {
    return <p className="text-destructive p-8">{error ?? 'Form unavailable'}</p>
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
        <p className="text-destructive mb-4 text-sm" role="alert">
          {formError}
        </p>
      )}
      {saveNotice != null && (
        <p className="text-muted-foreground mb-4 text-sm" role="status">
          {saveNotice}
        </p>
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

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/g/:assignmentSlug" element={<ClaimPage />} />
      <Route path="/g/:assignmentSlug/packet" element={<PacketPage />} />
      <Route path="/g/:assignmentSlug/items/:itemId" element={<ItemPage />} />
    </Routes>
  )
}
