import { readFileSync } from 'node:fs'
import path from 'node:path'
import { QueryClient } from '@tanstack/react-query'
import { render as rtlRender, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactElement } from 'react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ORG_TYPES } from '@quiver/types'
import type {
  NoahEsActivityNotice,
  NoahEsActivitySummary,
  NoahEsConnectionResponse,
  SessionPrincipal,
} from '@quiver/types'
import { resetAllQueries } from '@/lib/resetAppState'
import { buildOrgDetailNav } from '@/shells/buildOrgDetailNav'
import { buildFeatureNavGroups } from '@/shells/buildFeatureNavGroups'
import { NoahEsConnectionPanel } from '@/components/admin/orgs/NoahEsConnectionPanel'
import { NoahEsEventActivityPanel } from '@/components/admin/orgs/NoahEsEventActivityPanel'

function render(ui: ReactElement) {
  const view = rtlRender(<MemoryRouter>{ui}</MemoryRouter>)
  return {
    ...view,
    rerender(next: ReactElement) {
      view.rerender(<MemoryRouter>{next}</MemoryRouter>)
    },
  }
}

const AUD = ORG_TYPES.find((t) => t.key === 'aud_practice')!.code
const NETWORK = ORG_TYPES.find((t) => t.key === 'network')!.code

const baseConnection: NoahEsConnectionResponse = {
  practiceSlug: 'acme',
  operatorStatus: 'not_started',
  source: null,
  tenantId: null,
  claimedTenantId: null,
  apiBaseUrl: null,
  appConnectionId: null,
  portalUrl: null,
  grantSummary: { granted: [], denied: [], pending: [], missing: [] },
  lastFailure: null,
  readProbe: null,
  grantUpdatePending: false,
  latestHarvest: null,
  eventIngest: {
    subscriptionState: 'not_registered',
    lastEventReceivedAt: null,
    pendingCount: 0,
    oldestPendingAgeSeconds: null,
  },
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
    expect(page).toContain('client.noahEs.updateConnection')
    const activityHook = readFileSync(
      path.resolve(__dirname, '../../hooks/useNoahEsEventActivity.ts'),
      'utf8',
    )
    expect(activityHook).toContain('client.noahEs.getEventActivity')
    expect(activityHook).toContain("['noahEsEventActivity', orgSlug, window]")
    const activityPage = readFileSync(
      path.resolve(__dirname, '../../routes/admin/orgs/[slug]/noah-es/activity.tsx'),
      'utf8',
    )
    expect(activityPage).toContain('useNoahEsEventActivity')
    qc.setQueryData(['noahEsEventActivity', 'acme', '7d'], { pages: [] })
    await resetAllQueries(qc)
    expect(qc.getQueryData(['noahEsEventActivity', 'acme', '7d'])).toBeUndefined()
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
        updateError={null}
        starting={false}
        refreshing={false}
        updating={false}
        onStart={() => {}}
        onRefresh={() => {}}
        onUpdate={() => {}}
      />,
    )
    expect(screen.getByText('HIMSA rejected the app credentials.')).toBeInTheDocument()
    expect(screen.queryByText(/one HIMSA registration versus two/)).not.toBeInTheDocument()
  })

  it('reads a missing registration as unhealthy and a quiet active one as quiet', () => {
    const panel = (ingest: NoahEsConnectionResponse['eventIngest']) => (
      <NoahEsConnectionPanel
        loading={false}
        error={false}
        connection={{
          ...baseConnection,
          operatorStatus: 'connected_full',
          source: 'quiver_operator',
          eventIngest: ingest,
        }}
        startError={null}
        refreshError={null}
        updateError={null}
        starting={false}
        refreshing={false}
        updating={false}
        onStart={() => {}}
        onRefresh={() => {}}
        onUpdate={() => {}}
      />
    )
    const { rerender } = render(
      panel({
        subscriptionState: 'missing',
        lastEventReceivedAt: null,
        pendingCount: 0,
        oldestPendingAgeSeconds: null,
      }),
    )
    const box = screen.getByTestId('noah-es-event-ingest')
    expect(box).toHaveTextContent('Registration is missing')
    expect(box).toHaveTextContent('Zero waiting is not a sign that notices are healthy')
    expect(box.textContent?.toLowerCase()).not.toContain('real time')

    rerender(
      panel({
        subscriptionState: 'active',
        lastEventReceivedAt: '2026-10-01T15:04:00.000Z',
        pendingCount: 0,
        oldestPendingAgeSeconds: null,
      }),
    )
    const quiet = screen.getByTestId('noah-es-event-ingest')
    expect(quiet).toHaveTextContent('Registration is active')
    expect(quiet).toHaveTextContent('No notices are waiting')
    expect(quiet).toHaveTextContent('arrived')
    expect(quiet.textContent).not.toMatch(/\.\./)
    expect(quiet.textContent).not.toContain('2026-10-01T15:04:00.000Z')
    expect(
      within(screen.getByTestId('noah-es-connection-main')).queryByTestId('noah-es-event-ingest'),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Webhook history' })).toHaveAttribute(
      'href',
      '/admin/orgs/acme/noah-es/activity',
    )
    expect(quiet.textContent?.toLowerCase()).not.toContain('failed')
    expect(quiet.textContent?.toLowerCase()).not.toContain('real time')

    rerender(
      panel({
        subscriptionState: 'not_registered',
        lastEventReceivedAt: null,
        pendingCount: 0,
        oldestPendingAgeSeconds: null,
      }),
    )
    expect(screen.getByTestId('noah-es-event-ingest')).toHaveTextContent(
      'Refresh grant registers it',
    )
  })

  it('shows the bound tenant and portal link, and a partial grant as a warning', async () => {
    const connection: NoahEsConnectionResponse = {
      ...baseConnection,
      operatorStatus: 'connected_partial',
      source: 'quiver_operator',
      tenantId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      apiBaseUrl: 'https://api.example.test',
      appConnectionId: 'app',
      portalUrl: 'https://portal.example.test/ManageAppConnections/Approve?id=1',
      grantSummary: {
        granted: ['FirstName', '16'],
        denied: ['BirthDate'],
        pending: [],
        missing: ['1'],
      },
      readProbe: {
        checkedAt: '2026-09-29T16:00:00.000Z',
        list: 'empty',
        detail: 'skipped',
      },
    }
    render(
      <NoahEsConnectionPanel
        loading={false}
        error={false}
        connection={connection}
        startError={null}
        refreshError={null}
        updateError={null}
        starting={false}
        refreshing={false}
        updating={false}
        onStart={() => {}}
        onRefresh={() => {}}
        onUpdate={() => {}}
      />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('Connected — partial')
    expect(screen.getByRole('status')).toHaveTextContent('not returned')
    expect(screen.getByRole('tab', { name: /Patient fields/ })).toHaveTextContent('1 of 2')
    expect(screen.getByRole('tab', { name: /Data types/ })).toHaveTextContent('1 of 2')
    const fields = screen.getByRole('table', { name: 'NOAH ES Patient fields' })
    expect(fields.parentElement).toHaveStyle({ maxHeight: '420px' })
    expect(fields.parentElement).toHaveClass('overflow-auto')
    expect(within(fields).getByRole('columnheader', { name: 'Requested' })).toBeInTheDocument()
    expect(within(fields).getByRole('columnheader', { name: 'Approved' })).toBeInTheDocument()
    const birthDate = within(fields).getByRole('row', { name: /BirthDate/ })
    expect(within(birthDate).getByRole('img', { name: 'Requested' })).toBeInTheDocument()
    expect(within(birthDate).getAllByRole('cell')[2]).toHaveTextContent('Denied')
    const firstName = within(fields).getByRole('row', { name: /FirstName/ })
    expect(within(firstName).getByRole('img', { name: 'Approved' })).toBeInTheDocument()
    expect(screen.queryByRole('row', { name: /1 audiogram/ })).not.toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: /Data types/ }))
    const dataTypes = screen.getByRole('table', { name: 'NOAH ES Data types' })
    const audiogram = within(dataTypes).getByRole('row', { name: /1 audiogram/ })
    expect(within(audiogram).getByText('Not returned')).toHaveClass('sr-only')
    expect(within(audiogram).queryByRole('img', { name: 'Approved' })).not.toBeInTheDocument()
    const tympanometry = within(dataTypes).getByRole('row', { name: /16 tympanometry/ })
    expect(within(tympanometry).getByRole('img', { name: 'Approved' })).toBeInTheDocument()
    expect(screen.queryByRole('row', { name: /BirthDate/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Update request' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reconnect' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('will not use')
    expect(screen.getByText(/No patients, so no chart was opened/)).toBeInTheDocument()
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
        updateError={null}
        starting={false}
        refreshing={false}
        updating={false}
        onStart={() => {}}
        onRefresh={() => {}}
        onUpdate={() => {}}
      />,
    )
    expect(screen.getByLabelText('Tenant ID')).toBeInTheDocument()
    expect(screen.getByText(/Find this in the Noah ES portal under My Account/)).toBeInTheDocument()
    const help = screen.getByRole('link', { name: 'How to find my Tenant ID' })
    expect(help).toHaveAttribute(
      'href',
      'https://himsanoah.atlassian.net/wiki/spaces/AD/pages/3814457376/How+to+find+my+Tenant+ID',
    )
    expect(help).toHaveAttribute('target', '_blank')
    expect(help).toHaveAttribute('rel', 'noopener noreferrer')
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
        updateError={null}
        starting={false}
        refreshing={false}
        updating={false}
        onStart={() => {}}
        onRefresh={() => {}}
        onUpdate={() => {}}
      />,
    )
    expect(screen.getByTestId('noah-es-retry-tenant-id')).toHaveTextContent(tenantId)
    expect(screen.getByLabelText('Tenant ID')).toHaveValue(tenantId)
  })

  it('shows harvest counts, an empty run, and a busy error', async () => {
    const user = userEvent.setup()
    const onHarvest = vi.fn()
    const { rerender } = render(
      <NoahEsConnectionPanel
        loading={false}
        error={false}
        connection={{ ...baseConnection, operatorStatus: 'connected_partial', tenantId: 'tenant' }}
        startError={null}
        refreshError={null}
        updateError={null}
        starting={false}
        refreshing={false}
        updating={false}
        harvestError={null}
        onHarvest={onHarvest}
        onStart={() => {}}
        onRefresh={() => {}}
        onUpdate={() => {}}
      />,
    )
    expect(screen.getByText('No harvest yet.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Harvest' }))
    expect(onHarvest).toHaveBeenCalledOnce()
    rerender(
      <NoahEsConnectionPanel
        loading={false}
        error={false}
        connection={{
          ...baseConnection,
          operatorStatus: 'connected_full',
          tenantId: 'tenant',
          latestHarvest: {
            status: 'running',
            patientsSeen: 4,
            patientsFailed: 1,
            actionsCaptured: 3,
            measuresWritten: 2,
            measuresFailed: 0,
            actionsCaptureOnly: 1,
            actionsSkippedDenied: 0,
            parseRejected: {
              over_parse_cap: 0,
              base64_over_cap: 1,
              inflate_output_cap: 0,
              inflate_ratio: 0,
              doctype: 0,
              malformed: 0,
              over_capture_string_cap: 0,
              over_capture_total_cap: 0,
              decode_timeout: 0,
              over_display_cap: 0,
              over_review_budget: 0,
            },
            actionIdMissing: true,
            stopReason: null,
          },
        }}
        startError={null}
        refreshError={null}
        updateError={null}
        starting={false}
        refreshing={false}
        updating={false}
        harvesting
        harvestError="A harvest or another ingest is already running for this practice. Scheduled Suno harvest waits until it finishes."
        onHarvest={onHarvest}
        onStart={() => {}}
        onRefresh={() => {}}
        onUpdate={() => {}}
      />,
    )
    expect(screen.getByRole('button', { name: 'Harvest running' })).toBeDisabled()
    expect(screen.getByText(/Patients 4/)).toBeInTheDocument()
    expect(screen.getByText('Parse rejected: base64_over_cap 1.')).toBeInTheDocument()
    expect(screen.getByText(/later action reads were skipped/)).toBeInTheDocument()
    expect(screen.getByText(/already running/)).toBeInTheDocument()
  })

  it('offers reconnect after a trashed connection and hides the old grant', () => {
    render(
      <NoahEsConnectionPanel
        loading={false}
        error={false}
        connection={{
          ...baseConnection,
          operatorStatus: 'revoked',
          source: 'quiver_operator',
          tenantId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
          portalUrl: 'https://portal.example.test/ManageAppConnections/Approve?id=1',
        }}
        startError={null}
        refreshError={null}
        updateError={null}
        starting={false}
        refreshing={false}
        updating={false}
        onStart={() => {}}
        onRefresh={() => {}}
        onUpdate={() => {}}
      />,
    )
    expect(screen.getByRole('button', { name: 'Reconnect' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Update request' })).not.toBeInTheDocument()
    expect(screen.queryByRole('table', { name: /NOAH ES/ })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('This practice is not connected')
    expect(screen.getByRole('status').textContent).not.toMatch(/Noah ES is broken|HIMSA/)
  })

  it('shows a scored refusal as denied rows and reconnect', () => {
    render(
      <NoahEsConnectionPanel
        loading={false}
        error={false}
        connection={{
          ...baseConnection,
          operatorStatus: 'revoked',
          source: 'quiver_operator',
          tenantId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
          grantSummary: {
            granted: [],
            denied: ['FirstName'],
            pending: [],
            missing: [],
          },
        }}
        startError={null}
        refreshError={null}
        updateError={null}
        starting={false}
        refreshing={false}
        updating={false}
        onStart={() => {}}
        onRefresh={() => {}}
        onUpdate={() => {}}
      />,
    )
    expect(screen.getByRole('button', { name: 'Reconnect' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Update request' })).not.toBeInTheDocument()
    const row = screen.getByRole('row', { name: /FirstName/ })
    expect(within(row).getByText('Denied')).toBeInTheDocument()
    expect(within(row).queryByRole('img', { name: 'Approved' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Nothing requested is approved')
  })

  it('keeps harvest on a partial grant and hides update while approval is pending', () => {
    const { rerender } = render(
      <NoahEsConnectionPanel
        loading={false}
        error={false}
        connection={{
          ...baseConnection,
          operatorStatus: 'connected_partial',
          tenantId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        }}
        startError={null}
        refreshError={null}
        updateError={null}
        starting={false}
        refreshing={false}
        updating={false}
        onHarvest={() => {}}
        onStart={() => {}}
        onRefresh={() => {}}
        onUpdate={() => {}}
      />,
    )
    expect(screen.getByRole('button', { name: 'Update request' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Harvest' })).toBeInTheDocument()
    rerender(
      <NoahEsConnectionPanel
        loading={false}
        error={false}
        connection={{
          ...baseConnection,
          operatorStatus: 'pending_approval',
          source: 'quiver_operator',
          tenantId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
          portalUrl: 'https://portal.example.test/ManageAppConnections/Approve?id=9',
        }}
        startError={null}
        refreshError={null}
        updateError={null}
        starting={false}
        refreshing={false}
        updating={false}
        onHarvest={() => {}}
        onStart={() => {}}
        onRefresh={() => {}}
        onUpdate={() => {}}
      />,
    )
    expect(screen.getByRole('button', { name: 'Refresh grant' })).toBeInTheDocument()
    expect(screen.getByTestId('noah-es-portal-url')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Update request' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reconnect' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Harvest' })).not.toBeInTheDocument()
  })

  it('shows a patient and the CDR effect without a HIMSA id', () => {
    const summary: NoahEsActivitySummary = {
      patientsAdded: 0,
      chartsRefreshed: 1,
      sessionsFirstStored: 1,
      measureNotices: 0,
      captureOnlyNotices: 0,
      collapsedNotices: 0,
      selfEchoNotices: 0,
      grantRefreshes: 0,
      failed: [],
      waiting: 2,
    }
    const notice: NoahEsActivityNotice = {
      receivedAt: '2026-10-05T19:56:00.000Z',
      kind: 'patient_created',
      kindLabel: 'Patient created',
      effect: 'chart_refreshed',
      label: 'Chart refreshed, matched by Noah id',
      matchBy: 'guid',
      failure: null,
      patient: { slug: 'pat-ada', displayName: 'Ada Lovelace' },
      dataTypeLabel: null,
      firstSessionFromNotice: false,
    }
    const { rerender } = render(
      <NoahEsEventActivityPanel
        loading={false}
        error={false}
        window="7d"
        onWindow={() => {}}
        summary={summary}
        collapses={[]}
        notices={[notice]}
        hasMore={false}
        loadingMore={false}
        onMore={() => {}}
        canOpenChart
        practiceSlug="acme"
      />,
    )
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument()
    expect(screen.getByText('Chart refreshed, matched by Noah id')).toBeInTheDocument()
    expect(screen.getByText('Still waiting').parentElement).toHaveTextContent('2')
    expect(document.body.textContent).not.toContain('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')
    expect(document.body.textContent).not.toContain('href')
    rerender(
      <NoahEsEventActivityPanel
        loading={false}
        error={false}
        window="7d"
        onWindow={() => {}}
        summary={{ ...summary, waiting: 0 }}
        collapses={[]}
        notices={[]}
        hasMore={false}
        loadingMore={false}
        onMore={() => {}}
        canOpenChart={false}
        practiceSlug="acme"
      />,
    )
    expect(screen.getByText('No notices in this window.')).toBeInTheDocument()
  })

  it('AC5 & AC7: shows a not_connected harvest as Stopped (not Failed) and never blames Noah ES across denied, removed, revoked, or pending states', () => {
    const blamePattern =
      /noah es (is )?(down|broken|failing|crashed|not functioning|outage|error)|crash(ed)?/i

    const { rerender } = render(
      <NoahEsConnectionPanel
        loading={false}
        error={false}
        connection={{
          ...baseConnection,
          operatorStatus: 'connected_full',
          tenantId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
          latestHarvest: {
            status: 'stopped',
            patientsSeen: 0,
            patientsFailed: 0,
            actionsCaptured: 0,
            measuresWritten: 0,
            measuresFailed: 0,
            actionsCaptureOnly: 0,
            actionsSkippedDenied: 0,
            parseRejected: {
              over_parse_cap: 0,
              base64_over_cap: 0,
              inflate_output_cap: 0,
              inflate_ratio: 0,
              doctype: 0,
              malformed: 0,
              over_capture_string_cap: 0,
              over_capture_total_cap: 0,
              decode_timeout: 0,
              over_display_cap: 0,
              over_review_budget: 0,
            },
            actionIdMissing: false,
            stopReason: 'not_connected',
          },
        }}
        startError={null}
        refreshError={null}
        updateError={null}
        starting={false}
        refreshing={false}
        updating={false}
        onHarvest={() => {}}
        onStart={() => {}}
        onRefresh={() => {}}
        onUpdate={() => {}}
      />,
    )
    const harvestBox = screen.getByTestId('noah-es-harvest')
    expect(harvestBox).toHaveTextContent('Stopped.')
    expect(harvestBox).toHaveTextContent(
      'Stopped because the practice was not connected when the grant was read.',
    )
    expect(harvestBox.textContent).not.toMatch(/\bfailed\b/i)
    expect(harvestBox.textContent ?? '').not.toMatch(blamePattern)

    const states: NoahEsConnectionResponse[] = [
      {
        ...baseConnection,
        operatorStatus: 'connected_partial',
        tenantId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        grantSummary: { granted: ['FirstName'], denied: ['1'], pending: [], missing: [] },
      },
      {
        ...baseConnection,
        operatorStatus: 'denied',
        tenantId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        grantSummary: { granted: [], denied: ['FirstName', '1'], pending: [], missing: [] },
      },
      {
        ...baseConnection,
        operatorStatus: 'revoked',
        tenantId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      },
      {
        ...baseConnection,
        operatorStatus: 'revoked',
        tenantId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        grantSummary: { granted: [], denied: ['FirstName'], pending: [], missing: [] },
      },
      {
        ...baseConnection,
        operatorStatus: 'pending_approval',
        tenantId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      },
    ]

    for (const connection of states) {
      rerender(
        <NoahEsConnectionPanel
          loading={false}
          error={false}
          connection={connection}
          startError={null}
          refreshError={null}
          updateError={null}
          starting={false}
          refreshing={false}
          updating={false}
          onStart={() => {}}
          onRefresh={() => {}}
          onUpdate={() => {}}
        />,
      )
      const text = document.body.textContent ?? ''
      expect(text).not.toMatch(blamePattern)
      expect(text).not.toMatch(/\bfailed\b/i)
    }

    // Webhook history shows ignored notices neutrally, not as failures
    rerender(
      <NoahEsEventActivityPanel
        loading={false}
        error={false}
        window="7d"
        onWindow={() => {}}
        summary={{
          patientsAdded: 0,
          chartsRefreshed: 0,
          sessionsFirstStored: 0,
          measureNotices: 0,
          captureOnlyNotices: 0,
          collapsedNotices: 0,
          selfEchoNotices: 0,
          grantRefreshes: 1,
          failed: [],
          waiting: 0,
        }}
        collapses={[]}
        notices={[
          {
            receivedAt: '2026-12-01T12:00:00.000Z',
            kind: 'action_updated',
            kindLabel: 'Action updated',
            effect: 'ignored',
            label: 'Ignored',
            matchBy: null,
            failure: null,
            patient: null,
            dataTypeLabel: null,
            firstSessionFromNotice: false,
          },
        ]}
        hasMore={false}
        loadingMore={false}
        onMore={() => {}}
        canOpenChart={false}
        practiceSlug="acme"
      />,
    )
    expect(screen.getByText('Ignored')).toBeInTheDocument()
    expect(document.body.textContent ?? '').not.toMatch(blamePattern)
  })
})
