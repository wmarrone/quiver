import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { AcquisitionSellerApiError } from '@quiver/api-client'
import type { SellerAcquisitionDealResponse } from '@quiver/types'
import { Alert, AlertDescription } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Field, FieldLabel } from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { sellerApi } from './sellerApi'

function LoadingState() {
  return (
    <div className="text-muted-foreground flex items-center gap-2 p-8 text-sm">
      <Spinner className="size-4" />
      Loading…
    </div>
  )
}

export function SellerClaimPage() {
  const { inviteSlug = '' } = useParams()
  const [params] = useSearchParams()
  const token = params.get('t') ?? ''
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)

  async function claim() {
    if (token.length === 0) {
      setError('This link is missing its access code.')
      return
    }
    try {
      await sellerApi.claim(token)
      navigate(`/s/${inviteSlug}/home`, { replace: true })
    } catch {
      setError('This link is invalid or no longer available.')
    }
  }

  return (
    <main className="mx-auto max-w-lg space-y-4 p-8">
      <h1 className="text-h2">Continue with Arrow</h1>
      <p className="text-muted-foreground text-sm">
        This link is for your practice conversation with Arrow.
      </p>
      {error != null && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Button onClick={() => void claim()}>Continue</Button>
    </main>
  )
}

function Chrome({ deal }: { deal: SellerAcquisitionDealResponse }) {
  const c = deal.chrome
  return (
    <section className="space-y-3 rounded-lg border p-4">
      <h2 className="text-h3">{c.title}</h2>
      <div>
        <div className="text-muted-foreground text-xs uppercase">Where you are</div>
        <p>{c.whereYouAre}</p>
      </div>
      <div>
        <div className="text-muted-foreground text-xs uppercase">What is on you</div>
        <p>{c.whatsOnYou}</p>
      </div>
      <div>
        <div className="text-muted-foreground text-xs uppercase">What Arrow is doing</div>
        <p>{c.whatArrowIsDoing}</p>
      </div>
      <div>
        <div className="text-muted-foreground text-xs uppercase">What is next</div>
        <p>{c.whatsNext}</p>
      </div>
      <div>
        <div className="text-muted-foreground text-xs uppercase">Already done</div>
        <p>{c.alreadyDone}</p>
      </div>
    </section>
  )
}

export function SellerHomePage() {
  const [deal, setDeal] = useState<SellerAcquisitionDealResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [legalName, setLegalName] = useState('')
  const [contactName, setContactName] = useState('')
  const [contactRole, setContactRole] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [nextSentence, setNextSentence] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    void sellerApi
      .getDeal()
      .then((d) => {
        setDeal(d)
        setLegalName(d.legalName)
        setContactName(d.primarySellerContactName ?? '')
        setContactRole(d.primarySellerContactRole ?? '')
        setContactEmail(d.primarySellerContactEmail ?? '')
        setNextSentence(d.nextSentence)
      })
      .catch((err: unknown) => {
        if (
          err instanceof AcquisitionSellerApiError &&
          (err.status === 401 || err.status === 404)
        ) {
          setError('This link is no longer available.')
          return
        }
        setError('Unable to open this conversation.')
      })
  }, [])

  if (error != null) {
    return (
      <main className="mx-auto max-w-lg space-y-4 p-8">
        <h1 className="text-h1">Not available</h1>
        <p className="text-muted-foreground text-sm">{error}</p>
      </main>
    )
  }
  if (deal == null) return <LoadingState />

  return (
    <main className="mx-auto max-w-lg space-y-6 p-8">
      <h1 className="text-h1">{deal.chrome.title}</h1>
      <Chrome deal={deal} />
      {deal.chrome.askKind === 'name_contact' ? (
        <form
          className="space-y-3 rounded-lg border p-4"
          onSubmit={(e) => {
            e.preventDefault()
            setSaving(true)
            void sellerApi
              .patchDeal({
                legalName: legalName.trim(),
                primarySellerContactName: contactName.trim() || null,
                primarySellerContactRole: contactRole.trim() || null,
                primarySellerContactEmail: contactEmail.trim() || null,
              })
              .then((next) => {
                setDeal(next)
                setNextSentence(next.nextSentence)
              })
              .catch((err: unknown) => {
                setError(err instanceof Error ? err.message : 'Unable to save')
              })
              .finally(() => setSaving(false))
          }}
        >
          <h2 className="text-h3">Confirm practice name and primary contact</h2>
          <Field>
            <FieldLabel htmlFor="seller-legal">Practice name</FieldLabel>
            <Input
              id="seller-legal"
              value={legalName}
              onChange={(e) => setLegalName(e.target.value)}
              required
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="seller-contact">Primary contact</FieldLabel>
            <Input
              id="seller-contact"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="seller-role">Role</FieldLabel>
            <Input
              id="seller-role"
              value={contactRole}
              onChange={(e) => setContactRole(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="seller-email">Email</FieldLabel>
            <Input
              id="seller-email"
              type="email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
            />
          </Field>
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Submit'}
          </Button>
        </form>
      ) : (
        <p className="text-muted-foreground text-sm">Nothing is needed from you right now.</p>
      )}
      {nextSentence != null ? <p className="text-sm">{nextSentence}</p> : null}
    </main>
  )
}
