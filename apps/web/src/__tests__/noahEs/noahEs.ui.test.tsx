import { readFileSync } from 'node:fs'
import path from 'node:path'
import { QueryClient } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ORG_TYPES } from '@quiver/types'
import type { NoahEsConnectionResponse, SessionPrincipal } from '@quiver/types'
import { resetAllQueries } from '@/lib/resetAppState'
import { buildOrgDetailNav } from '@/shells/buildOrgDetailNav'
import { buildFeatureNavGroups } from '@/shells/buildFeatureNavGroups'
import { NoahEsConnectionPanel } from '@/components/admin/orgs/NoahEsConnectionPanel'

const AUD = ORG_TYPES.find((t) => t.key === 'aud_practice')!.code
const NETWORK = ORG_TYPES.find((t) => t.key === 'network')!.code

const baseConnection: NoahEsConnectionResponse = {
  practiceSlug: 'acme',
  operatorStatus: 'not_started',
  source: null,
  linkIssuedAt: null,
  linkExpiresAt: null,
  tenantId: null,
  claimedTenantId: null,
  apiBaseUrl: null,
  appConnectionId: null,
  portalUrl: null,
  grantSummary: { granted: [], denied: [], pending: [] },
  lastFailure: null,
}

describe('NOAH ES web', () => {
  it('shows NOAH ES on a practice org page and not on a network', () => {
    const shown = buildOrgDetailNav({
      orgSlug: 'acme',
      orgName: 'Acme',
      orgType: AUD,
      features: [],
    })
    const link = shown.flatMap((group) => group.items).find((item) => item.title === 'NOAH ES')
    expect(link?.url).toBe('/admin/orgs/acme/noah-es')
    const network = buildOrgDetailNav({
      orgSlug: 'net',
      orgName: 'Net',
      orgType: NETWORK,
      features: [],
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
        features: [],
      },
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
    const page = readFileSync(
      path.resolve(__dirname, '../../routes/admin/orgs/[slug]/noah-es.tsx'),
      'utf8',
    )
    expect(page).toContain('client.noahEs.startConnection')
  })

  it('tells the operator when HIMSA rejects the system credentials', () => {
    render(
      <NoahEsConnectionPanel
        loading={false}
        error={false}
        connection={{
          ...baseConnection,
          operatorStatus: 'not_started',
          source: 'quiver_operator',
          lastFailure: 'client_credentials_rejected',
        }}
        startError={null}
        refreshError={null}
        starting={false}
        refreshing={false}
        onStart={() => {}}
        onRefresh={() => {}}
      />,
    )
    expect(screen.getByText('HIMSA rejected the app credentials.')).toBeInTheDocument()
    expect(screen.queryByText(/one HIMSA registration versus two/)).not.toBeInTheDocument()
  })

  it('shows the bound tenant and portal link, and a partial grant as a warning', () => {
    const connection: NoahEsConnectionResponse = {
      ...baseConnection,
      operatorStatus: 'connected_partial',
      source: 'quiver_operator',
      tenantId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      apiBaseUrl: 'https://api.example.test',
      appConnectionId: 'app',
      portalUrl: 'https://portal.example.test/ManageAppConnections/Approve?id=1',
      grantSummary: { granted: ['FirstName'], denied: ['BirthDate'], pending: [] },
    }
    render(
      <NoahEsConnectionPanel
        loading={false}
        error={false}
        connection={connection}
        startError={null}
        refreshError={null}
        starting={false}
        refreshing={false}
        onStart={() => {}}
        onRefresh={() => {}}
      />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('Connected — partial')
    expect(screen.getByText('Denied: BirthDate')).toBeInTheDocument()
    expect(screen.getByTestId('noah-es-tenant-id')).toHaveTextContent(connection.tenantId!)
    expect(screen.getByTestId('noah-es-portal-url')).toHaveAttribute('href', connection.portalUrl!)
    expect(screen.getByTestId('noah-es-portal-url')).toHaveAttribute('target', '_blank')
    expect(screen.getByTestId('noah-es-portal-url')).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.queryByLabelText('Tenant ID')).not.toBeInTheDocument()
  })

  it('asks for a tenant ID with the Noah portal help text', () => {
    render(
      <NoahEsConnectionPanel
        loading={false}
        error={false}
        connection={baseConnection}
        startError={null}
        refreshError={null}
        starting={false}
        refreshing={false}
        onStart={() => {}}
        onRefresh={() => {}}
      />,
    )
    expect(screen.getByLabelText('Tenant ID')).toBeInTheDocument()
    expect(
      screen.getByText('Find this in the Noah ES portal under My Account.'),
    ).toBeInTheDocument()
    expect(screen.queryByLabelText(/region/i)).not.toBeInTheDocument()
  })

  it('shows the tenant ID to submit again when the last post did not finish', () => {
    const tenantId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
    render(
      <NoahEsConnectionPanel
        loading={false}
        error={false}
        connection={{ ...baseConnection, claimedTenantId: tenantId }}
        startError={null}
        refreshError={null}
        starting={false}
        refreshing={false}
        onStart={() => {}}
        onRefresh={() => {}}
      />,
    )
    expect(screen.getByTestId('noah-es-retry-tenant-id')).toHaveTextContent(tenantId)
    expect(screen.getByLabelText('Tenant ID')).toHaveValue(tenantId)
  })
})
