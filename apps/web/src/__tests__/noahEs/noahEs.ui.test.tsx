import { readFileSync } from 'node:fs'
import path from 'node:path'
import { QueryClient } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ORG_TYPES } from '@quiver/types'
import type {
  FeatureAccessResponse,
  NoahEsConnectionResponse,
  SessionPrincipal,
} from '@quiver/types'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { resetAllQueries } from '@/lib/resetAppState'
import { buildOrgDetailNav } from '@/shells/buildOrgDetailNav'
import { buildFeatureNavGroups } from '@/shells/buildFeatureNavGroups'
import {
  NoahEsConnectionPanel,
  NoahEsFeatureGate,
} from '@/components/admin/orgs/NoahEsConnectionPanel'
import NoahEsApprovePage from '@/routes/noah-es/approve'

const AUD = ORG_TYPES.find((t) => t.key === 'aud_practice')!.code
const NETWORK = ORG_TYPES.find((t) => t.key === 'network')!.code

describe('NOAH ES web', () => {
  it('omits the org-detail link unless the feature is on for a practice', () => {
    const hidden = buildOrgDetailNav({
      orgSlug: 'acme',
      orgName: 'Acme',
      orgType: AUD,
      features: [],
    })
    const titles = hidden.flatMap((group) => group.items.map((item) => item.title))
    expect(titles).not.toContain('NOAH ES')
    const shown = buildOrgDetailNav({
      orgSlug: 'acme',
      orgName: 'Acme',
      orgType: AUD,
      features: ['integrations.noah_es'],
    })
    const link = shown.flatMap((group) => group.items).find((item) => item.title === 'NOAH ES')
    expect(link?.url).toBe('/admin/orgs/acme/noah-es')
    const network = buildOrgDetailNav({
      orgSlug: 'net',
      orgName: 'Net',
      orgType: NETWORK,
      features: ['integrations.noah_es'],
    })
    expect(network.flatMap((group) => group.items.map((item) => item.title))).not.toContain(
      'NOAH ES',
    )
  })

  it('does not put NOAH ES in the practice shell nav', () => {
    const principal: SessionPrincipal = {
      id: 1,
      slug: 'u',
      email: 'u@example.com',
      firstName: 'A',
      lastName: 'B',
      orgId: 1,
      orgSlug: 'acme',
      orgType: AUD,
      isAdmin: true,
      isProvider: false,
      cognitoSub: null,
      canAccessPhi: true,
      homeUserId: 1,
      homeOrgId: 1,
      homeOrgType: AUD,
      homeIsAdmin: true,
    }
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal,
      features: {
        features: ['integrations.noah_es'],
        decisions: {
          'integrations.noah_es': { granted: true, visible: true },
        },
      } as FeatureAccessResponse,
    })
    const blob = JSON.stringify(groups)
    expect(blob).not.toContain('NOAH ES')
  })

  it('clears the operator query key with resetAllQueries and the hook has no private reset', async () => {
    const qc = new QueryClient()
    qc.setQueryData(['noahEsConnection', 'acme'], { practiceSlug: 'acme' })
    await resetAllQueries(qc)
    expect(qc.getQueryData(['noahEsConnection', 'acme'])).toBeUndefined()
    const hook = readFileSync(path.resolve(__dirname, '../../hooks/useNoahEsConnection.ts'), 'utf8')
    expect(hook).toContain("['noahEsConnection', orgSlug]")
    expect(hook).toContain('client.noahEs.getConnection')
    expect(hook).not.toContain('resetNoahQueries')
    expect(hook).not.toMatch(/\bfetch\s*\(/)
  })

  it('tells the operator when HIMSA rejects the system credentials', () => {
    render(
      <NoahEsConnectionPanel
        loading={false}
        error={false}
        connection={{
          practiceSlug: 'acme',
          operatorStatus: 'link_issued',
          source: 'quiver_operator',
          linkIssuedAt: null,
          linkExpiresAt: null,
          tenantId: null,
          apiBaseUrl: null,
          appConnectionId: null,
          grantSummary: { granted: [], denied: [], pending: [] },
          lastFailure: 'client_credentials_rejected',
        }}
        mintedUrl={null}
        mintError={null}
        refreshError={null}
        minting={false}
        refreshing={false}
        onMint={() => {}}
        onRefresh={() => {}}
      />,
    )
    expect(screen.getByText(/rejected the app credentials/)).toBeInTheDocument()
    expect(screen.getByText(/one HIMSA registration versus two/)).toBeInTheDocument()
  })

  it('shows a partial grant as a warning and does not render a public grant fixture', async () => {
    const connection: NoahEsConnectionResponse = {
      practiceSlug: 'acme',
      operatorStatus: 'connected_partial',
      source: 'quiver_operator',
      linkIssuedAt: null,
      linkExpiresAt: null,
      tenantId: 'ten',
      apiBaseUrl: 'https://api.example.test',
      appConnectionId: 'app',
      grantSummary: { granted: ['FirstName'], denied: ['BirthDate'], pending: [] },
      lastFailure: null,
    }
    render(
      <NoahEsConnectionPanel
        loading={false}
        error={false}
        connection={connection}
        mintedUrl={null}
        mintError={null}
        refreshError={null}
        minting={false}
        refreshing={false}
        onMint={() => {}}
        onRefresh={() => {}}
      />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('Connected — partial')
    expect(screen.getByText('Denied: BirthDate')).toBeInTheDocument()
    render(<NoahEsFeatureGate enabled={false}>mint</NoahEsFeatureGate>)
    expect(screen.getByText('Not found')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mint approval link' })).not.toBeInTheDocument()
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        practiceName: 'Acme Hearing',
        continueNonce: 'nonce',
        alreadyInProgress: false,
        tenantId: 'secret-tenant',
        grantSummary: { granted: ['FirstName'], denied: [], pending: [] },
      }),
    })
    vi.stubGlobal('fetch', fetchMock)
    render(
      <MemoryRouter initialEntries={['/noah-es/approve/tok']}>
        <Routes>
          <Route
            path="/noah-es/approve/:token"
            element={
              <NoahEsApprovePage
                grantSummary={{ granted: ['ShouldNotRender'], denied: [], pending: [] }}
              />
            }
          />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Acme Hearing')).toBeInTheDocument()
    expect(screen.queryByText('ShouldNotRender')).not.toBeInTheDocument()
    expect(screen.queryByText('secret-tenant')).not.toBeInTheDocument()
    expect(screen.queryByText('FirstName')).not.toBeInTheDocument()
    const html = readFileSync(path.resolve(__dirname, '../../../index.html'), 'utf8')
    expect(html).toContain('<meta name="referrer" content="no-referrer" />')
    const page = readFileSync(path.resolve(__dirname, '../../routes/noah-es/approve.tsx'), 'utf8')
    expect(page).not.toContain('@quiver/api-client')
  })
})
