import { useEffect, useRef, useState } from 'react'
import { Link, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { GuestApiError } from '@quiver/api-client'
import { MarketingDownloadPage } from './MarketingDownloadPage'
import type { GuestPacketResponse, QuestionnaireSchema } from '@quiver/types'
import {
  answersAfterDocumentChange,
  getCustomRenderer,
  kioskActivityDue,
  kioskSessionEnded,
  KioskNeutralScreen,
  markKioskSessionEnded,
  QuestionnaireRunner,
  signatureAttestPayloadChanged,
  signatureSeen,
  useKioskIdle,
} from '@quiver/core-ui/components/questionnaire'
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
  const [consent, setConsent] = useState<
    Record<
      string,
      { title: string; summary: string; body: string; versionNumber: number; contentHash: string }
    >
  >({})
  const [consentCopyText, setConsentCopyText] = useState<string | undefined>()
  const [consentNotice, setConsentNotice] = useState<string | null>(null)
  const [signaturePresentations, setSignaturePresentations] = useState<
    Record<
      string,
      Record<
        string,
        { title: string; summary: string; body: string; versionNumber: number; contentHash: string }
      >
    >
  >({})
  const [kiosk, setKiosk] = useState(false)
  const lastPing = useRef<number | null>(null)
  const attestTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  async function endKiosk() {
    markKioskSessionEnded()
    if (attestTimer.current != null) clearTimeout(attestTimer.current)
    setAnswers({})
    setSignaturePresentations({})
    setConsent({})
    setConsentCopyText(undefined)
    setSchema(null)
    setTitle('')
    try {
      await guestApi.logout()
    } catch {
      // The grant may already be revoked.
    }
    navigate(`/g/${assignmentSlug}/ended`, { replace: true })
  }

  const { noteInput } = useKioskIdle(
    kiosk && !loading && schema != null && !kioskSessionEnded(),
    () => {
      void endKiosk()
    },
  )

  useEffect(() => {
    if (Number.isNaN(id)) return
    void guestApi
      .getItem(id)
      .then((detail) => {
        setTitle(detail.definition.title)
        setSlug(detail.definition.slug)
        setSchema(detail.definition.schema)
        setAnswers(detail.answers ?? {})
        setConsent(detail.consent ?? {})
        setSignaturePresentations(detail.signaturePresentations ?? {})
        setKiosk(detail.kiosk === true)
        setConsentNotice(null)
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

  if (kioskSessionEnded()) return <KioskNeutralScreen />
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
      {consentNotice != null && (
        <Alert className="mb-4">
          <AlertDescription>{consentNotice}</AlertDescription>
        </Alert>
      )}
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
          const previous = answers
          setAnswers(next)
          if (kiosk) {
            noteInput()
            const now = Date.now()
            if (kioskActivityDue(lastPing.current, now)) {
              lastPing.current = now
              void guestApi.noteActivity().catch(() => undefined)
            }
          }
          if (signatureAttestPayloadChanged(schema.questions, previous, next)) {
            if (attestTimer.current != null) clearTimeout(attestTimer.current)
            attestTimer.current = setTimeout(() => {
              const seen = signatureSeen(signaturePresentations)
              if (Object.keys(seen).length === 0) return
              void guestApi
                .attest(id, { answers: next, signatureSeen: seen })
                .catch((err: unknown) => {
                  if (
                    err instanceof GuestApiError &&
                    err.type === '/problems/consent-version-changed'
                  ) {
                    void guestApi.getItem(id).then((detail) => {
                      setConsent(detail.consent ?? {})
                      setSignaturePresentations(detail.signaturePresentations ?? {})
                      const signatureIds = (detail.definition.schema.questions ?? [])
                        .filter((question) => question.type === 'signature')
                        .map((question) => question.id)
                      setAnswers((current) =>
                        answersAfterDocumentChange(current, [
                          ...Object.keys(detail.consent ?? {}),
                          ...signatureIds,
                        ]),
                      )
                      setConsentNotice('This text changed. Read it again and make your choice.')
                    })
                  }
                })
            }, 400)
          }
          setFormError(null)
          setSaveNotice(null)
          setFieldErrors({})
        }}
        readOnly={readOnly}
        saving={saving}
        submitting={submitting}
        errors={fieldErrors}
        consentPresentations={consent}
        signaturePresentations={signaturePresentations}
        consentCopyText={consentCopyText}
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
                  const consentSeen = Object.fromEntries(
                    Object.entries(consent).map(([questionId, item]) => [
                      questionId,
                      { version: item.versionNumber, contentHash: item.contentHash },
                    ]),
                  )
                  const seen = signatureSeen(signaturePresentations)
                  if (Object.keys(seen).length > 0) {
                    await guestApi.attest(id, { answers, signatureSeen: seen })
                  }
                  const res = await guestApi.submitItem(id, {
                    answers,
                    consentSeen,
                    signatureSeen: seen,
                  })
                  const decided = Object.entries(consent).some(
                    ([questionId]) =>
                      answers[questionId] === 'agree' || answers[questionId] === 'decline',
                  )
                  let copy = res.consentCopy
                  if (copy == null && decided) {
                    try {
                      copy = await guestApi.getConsentCopy(id)
                    } catch {
                      copy = undefined
                    }
                  }
                  if (kiosk) {
                    await endKiosk()
                    return
                  }
                  if (copy != null) setConsentCopyText(copy)
                  setConsentNotice(null)
                  setSubmitted(true)
                  if (copy != null) return
                  if (res.scores.length > 0) {
                    setResult({ scores: res.scores })
                    if (CustomRenderer == null) {
                      navigate(`/g/${assignmentSlug}/packet`, { replace: true })
                    }
                    return { scores: res.scores }
                  }
                  navigate(`/g/${assignmentSlug}/packet`, { replace: true })
                } catch (err) {
                  if (
                    err instanceof GuestApiError &&
                    err.type === '/problems/consent-version-changed'
                  ) {
                    const detail = await guestApi.getItem(id)
                    setConsent(detail.consent ?? {})
                    setSignaturePresentations(detail.signaturePresentations ?? {})
                    const signatureIds = (detail.definition.schema.questions ?? [])
                      .filter((question) => question.type === 'signature')
                      .map((question) => question.id)
                    setAnswers((current) =>
                      answersAfterDocumentChange(current, [
                        ...Object.keys(detail.consent ?? {}),
                        ...signatureIds,
                      ]),
                    )
                    setFormError(null)
                    setConsentNotice('This text changed. Read it again and make your choice.')
                    return
                  }
                  if (err instanceof GuestApiError && err.type === '/problems/resign-required') {
                    const signatureIds = schema.questions
                      .filter((question) => question.type === 'signature')
                      .map((question) => question.id)
                    setAnswers((current) => answersAfterDocumentChange(current, signatureIds))
                    setFormError('re-sign required')
                    return
                  }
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

function KioskHistoryGuard() {
  const navigate = useNavigate()
  useEffect(() => {
    function stay() {
      if (!kioskSessionEnded()) return
      const slug = window.location.pathname.match(/^\/g\/([^/]+)/)?.[1]
      if (slug == null || window.location.pathname.endsWith('/ended')) return
      navigate(`/g/${slug}/ended`, { replace: true })
    }
    window.addEventListener('popstate', stay)
    window.addEventListener('pageshow', stay)
    return () => {
      window.removeEventListener('popstate', stay)
      window.removeEventListener('pageshow', stay)
    }
  }, [navigate])
  return null
}

export default function App() {
  return (
    <>
      <KioskHistoryGuard />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/m" element={<MarketingDownloadPage />} />
        <Route path="/g/:assignmentSlug" element={<ClaimPage />} />
        <Route path="/g/:assignmentSlug/packet" element={<PacketPage />} />
        <Route path="/g/:assignmentSlug/items/:itemId" element={<ItemPage />} />
        <Route path="/g/:assignmentSlug/ended" element={<KioskNeutralScreen />} />
      </Routes>
    </>
  )
}
