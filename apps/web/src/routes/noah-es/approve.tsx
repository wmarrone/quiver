import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import type { NoahEsGrantSummary, NoahEsPublicLandingResponse } from '@quiver/types'
import { getApiBaseUrl } from '@/lib/env'
import { Button } from '@quiver/core-ui/components/ui/button'

type LandingState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'network' }
  | { kind: 'ready'; body: NoahEsPublicLandingResponse }

/**
 * Public approval page. Does not use the staff API client (that client sends the session cookie).
 * Grant data is accepted and ignored so a fixture cannot be rendered here.
 */
export default function NoahEsApprovePage({
  grantSummary: _grantSummary,
}: {
  grantSummary?: NoahEsGrantSummary
} = {}) {
  void _grantSummary
  const params = useParams()
  const token = params.token ?? ''
  const [state, setState] = useState<LandingState>({ kind: 'loading' })
  const apiBase = getApiBaseUrl()

  useEffect(() => {
    let cancelled = false
    const url = `${apiBase}/noah-es/approve/${encodeURIComponent(token)}`
    void fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' })
      .then(async (response) => {
        if (cancelled) return
        if (!response.ok) {
          setState({ kind: 'failed' })
          return
        }
        const body = (await response.json()) as NoahEsPublicLandingResponse
        setState({
          kind: 'ready',
          body: {
            practiceName: body.practiceName,
            continueNonce: body.continueNonce,
            alreadyInProgress: body.alreadyInProgress,
          },
        })
      })
      .catch(() => {
        if (!cancelled) setState({ kind: 'network' })
      })
    return () => {
      cancelled = true
    }
  }, [apiBase, token])

  if (state.kind === 'loading') {
    return <p>Loading</p>
  }
  if (state.kind === 'network') {
    return <p>This page could not be loaded.</p>
  }
  if (state.kind === 'failed') {
    return <p>This link is unavailable.</p>
  }
  const action = `${apiBase}/noah-es/approve/${encodeURIComponent(token)}/continue`
  return (
    <main>
      <h1>Quiver</h1>
      <p>{state.body.practiceName}</p>
      {state.body.alreadyInProgress ? <p>This approval request is already in progress.</p> : null}
      <form method="POST" action={action}>
        <input type="hidden" name="nonce" value={state.body.continueNonce} />
        <Button type="submit">Continue</Button>
      </form>
    </main>
  )
}
