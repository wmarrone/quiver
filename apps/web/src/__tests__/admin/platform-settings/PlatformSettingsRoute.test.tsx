import AdminPlatformSettingsRoute from '@/routes/admin/platform-settings/index'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import type { PlatformSettingsMetaPayload } from '@quiver/types'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const defaultMeta: PlatformSettingsMetaPayload = {
  suno: {
    apiBaseUrl: 'https://prod.suno.tech',
    appBaseUrl: 'https://app.suno.tech',
    pageDelayMs: 1000,
    maxRetries: 5,
    rateLimitMaxRetries: 12,
    autoSyncIntervalMinutes: 240,
    scheduledHarvestMaxConcurrent: 2,
    scheduledHarvestMaxConcurrentHeavy: 1,
    fileFeedMissingTypeGraceHours: 6,
    visitWindowRefreshEnabled: true,
  },
  workQueue: { maxConcurrentHeavy: 1 },
  noahEs: {
    maxConcurrentEventDrains: 2,
    eventCatchUpOrgBatch: 8,
    maxConcurrentCollapses: 1,
    eventBurstCollapseThreshold: 200,
    eventDrainClaimBatch: 25,
    webhookMaxPerConnectionHour: 300,
    eventBacklogAlarmSeconds: 3600,
    subscriptionCheckIntervalMinutes: 360,
  },
  bullseye: { defaultChart: { rings: 3, breakpoints: [5, 10, 15] } },
  platform: {
    assistantMcp: false,
    assistantMcpOperator: false,
    assistantMcpWrite: false,
    assistantMcpWritePerMinute: 300,
    assistantMcpWritePerDay: 0,
    assistantMcpDeactivatePerHour: 60,
    assistantMcpUserPerMinute: 300,
    assistantMcpIpPerMinute: 300,
    documentsReaperEnabled: true,
    careVisitWorkspace: false,
    patientIntakeViewEnabled: false,
  },
  sources: {
    'suno.apiBaseUrl': 'default',
    'suno.appBaseUrl': 'default',
    'suno.pageDelayMs': 'default',
    'suno.maxRetries': 'default',
    'suno.rateLimitMaxRetries': 'default',
    'suno.autoSyncIntervalMinutes': 'default',
    'suno.scheduledHarvestMaxConcurrent': 'default',
    'suno.scheduledHarvestMaxConcurrentHeavy': 'default',
    'suno.fileFeedMissingTypeGraceHours': 'default',
    'suno.visitWindowRefreshEnabled': 'default',
    'workQueue.maxConcurrentHeavy': 'default',
    'noahEs.maxConcurrentEventDrains': 'default',
    'noahEs.eventCatchUpOrgBatch': 'default',
    'noahEs.maxConcurrentCollapses': 'default',
    'noahEs.eventBurstCollapseThreshold': 'default',
    'noahEs.eventDrainClaimBatch': 'default',
    'noahEs.webhookMaxPerConnectionHour': 'default',
    'noahEs.eventBacklogAlarmSeconds': 'default',
    'noahEs.subscriptionCheckIntervalMinutes': 'default',
    'bullseye.defaultChart': 'default',
    'platform.assistant_mcp': 'default',
    'platform.assistant_mcp_operator': 'default',
    'platform.assistant_mcp_write': 'default',
    'platform.assistant_mcp_write_per_minute': 'default',
    'platform.assistant_mcp_write_per_day': 'default',
    'platform.assistant_mcp_deactivate_per_hour': 'default',
    'platform.assistant_mcp_user_per_minute': 'default',
    'platform.assistant_mcp_ip_per_minute': 'default',
    'platform.documents_reaper_enabled': 'default',
    'platform.care_visit_workspace': 'default',
    'platform.patient_intake_view_enabled': 'default',
  },
  rejectedSources: {},
}

let putBody: unknown = null
let currentMeta: PlatformSettingsMetaPayload = defaultMeta

const server = setupServer(
  http.get(`${testApiBase}/api/internal/platform-settings`, () => HttpResponse.json(currentMeta)),
  http.put(`${testApiBase}/api/internal/platform-settings`, async ({ request }) => {
    putBody = await request.json()
    const body = putBody as PlatformSettingsMetaPayload
    currentMeta = {
      ...body,
      sources: {
        'suno.apiBaseUrl': 'database',
        'suno.appBaseUrl': 'database',
        'suno.pageDelayMs': 'database',
        'suno.maxRetries': 'database',
        'suno.rateLimitMaxRetries': 'database',
        'suno.autoSyncIntervalMinutes': 'database',
        'suno.scheduledHarvestMaxConcurrent': 'database',
        'suno.scheduledHarvestMaxConcurrentHeavy': 'database',
        'suno.fileFeedMissingTypeGraceHours': 'database',
        'suno.visitWindowRefreshEnabled': 'database',
        'workQueue.maxConcurrentHeavy': 'database',
        'noahEs.maxConcurrentEventDrains': 'database',
        'noahEs.eventCatchUpOrgBatch': 'database',
        'noahEs.maxConcurrentCollapses': 'database',
        'noahEs.eventBurstCollapseThreshold': 'database',
        'noahEs.eventDrainClaimBatch': 'database',
        'noahEs.webhookMaxPerConnectionHour': 'database',
        'noahEs.eventBacklogAlarmSeconds': 'database',
        'noahEs.subscriptionCheckIntervalMinutes': 'database',
        'bullseye.defaultChart': 'database',
        'platform.assistant_mcp': 'database',
        'platform.assistant_mcp_operator': 'database',
        'platform.assistant_mcp_write': 'database',
        'platform.assistant_mcp_write_per_minute': 'database',
        'platform.assistant_mcp_write_per_day': 'database',
        'platform.assistant_mcp_deactivate_per_hour': 'database',
        'platform.assistant_mcp_user_per_minute': 'database',
        'platform.assistant_mcp_ip_per_minute': 'database',
        'platform.documents_reaper_enabled': 'database',
        'platform.care_visit_workspace': 'database',
        'platform.patient_intake_view_enabled': 'database',
      },
      rejectedSources: {},
    }
    return new HttpResponse(null, { status: 204 })
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  putBody = null
  currentMeta = defaultMeta
})
afterAll(() => server.close())

function renderPage() {
  return renderWithProviders(<AdminPlatformSettingsRoute />, {
    path: '/admin/platform-settings',
    initialEntries: ['/admin/platform-settings'],
  })
}

describe('AdminPlatformSettingsRoute', () => {
  it('loads catalog labels and effective values', async () => {
    renderPage()
    const baseUrl = await screen.findByRole('textbox', { name: 'Suno API base URL' })
    expect(baseUrl).toHaveValue('https://prod.suno.tech')
    expect(screen.getByRole('heading', { name: 'Suno integration' })).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: 'Page delay (ms)' })).toHaveValue(1000)
    expect(screen.getByRole('button', { name: 'Save settings' })).toBeInTheDocument()
  })

  it('save PUTs the edited payload', async () => {
    const user = userEvent.setup()
    renderPage()
    const delay = await screen.findByRole('spinbutton', { name: 'Page delay (ms)' })
    await user.clear(delay)
    await user.type(delay, '1500')
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    await waitFor(() => expect(putBody).not.toBeNull())
    expect(putBody).toMatchObject({
      suno: {
        apiBaseUrl: 'https://prod.suno.tech',
        pageDelayMs: 1500,
        maxRetries: 5,
        rateLimitMaxRetries: 12,
        autoSyncIntervalMinutes: 240,
        scheduledHarvestMaxConcurrent: 2,
        scheduledHarvestMaxConcurrentHeavy: 1,
        fileFeedMissingTypeGraceHours: 6,
      },
      workQueue: { maxConcurrentHeavy: 1 },
      noahEs: {
        maxConcurrentEventDrains: 2,
        eventCatchUpOrgBatch: 8,
        maxConcurrentCollapses: 1,
        eventBurstCollapseThreshold: 200,
        eventDrainClaimBatch: 25,
        webhookMaxPerConnectionHour: 300,
        eventBacklogAlarmSeconds: 3600,
        subscriptionCheckIntervalMinutes: 360,
      },
      bullseye: { defaultChart: { rings: 3, breakpoints: [5, 10, 15] } },
      platform: {
        assistantMcp: false,
        assistantMcpOperator: false,
        assistantMcpWrite: false,
        assistantMcpWritePerMinute: 300,
        assistantMcpWritePerDay: 0,
        assistantMcpDeactivatePerHour: 60,
        assistantMcpUserPerMinute: 300,
        assistantMcpIpPerMinute: 300,
        documentsReaperEnabled: true,
        careVisitWorkspace: false,
        patientIntakeViewEnabled: false,
      },
    })
    await waitFor(() => expect(screen.getAllByText('Database').length).toBeGreaterThan(0))
    expect(putBody).toMatchObject({
      bullseye: { defaultChart: { rings: 3, breakpoints: [5, 10, 15] } },
      platform: {
        assistantMcp: false,
        assistantMcpOperator: false,
        assistantMcpWrite: false,
        assistantMcpWritePerMinute: 300,
        assistantMcpWritePerDay: 0,
        assistantMcpDeactivatePerHour: 60,
        assistantMcpUserPerMinute: 300,
        assistantMcpIpPerMinute: 300,
        documentsReaperEnabled: true,
        careVisitWorkspace: false,
        patientIntakeViewEnabled: false,
      },
    })
  })

  it('shows a rejected-row badge and pads the last gap to 24', async () => {
    currentMeta = {
      ...defaultMeta,
      bullseye: { defaultChart: { rings: 4, breakpoints: [3, 6, 10, 17] } },
      platform: {
        assistantMcp: false,
        assistantMcpOperator: false,
        assistantMcpWrite: false,
        assistantMcpWritePerMinute: 300,
        assistantMcpWritePerDay: 0,
        assistantMcpDeactivatePerHour: 60,
        assistantMcpUserPerMinute: 300,
        assistantMcpIpPerMinute: 300,
        documentsReaperEnabled: true,
        careVisitWorkspace: false,
        patientIntakeViewEnabled: false,
      },
      sources: { ...defaultMeta.sources, 'bullseye.defaultChart': 'default' },
      rejectedSources: { 'bullseye.defaultChart': ['database'] },
    }
    renderPage()
    expect(
      await screen.findByText('Stored value invalid. Using default/environment'),
    ).toBeInTheDocument()
    expect(screen.getByText('Saving this form replaces the stored value.')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Rings' }), { target: { value: '5' } })
    expect(screen.getByRole('spinbutton', { name: 'Breakpoint 5' })).toHaveValue(24)
  })

  it('blocks save for a non-increasing breakpoint and a value above 200', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('spinbutton', { name: 'Rings' })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Breakpoint 2' }), {
      target: { value: '5' },
    })
    expect(screen.getByRole('alert')).toHaveTextContent('Breakpoints must be strictly increasing')
    expect(screen.getByRole('button', { name: 'Save settings' })).toBeDisabled()

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Breakpoint 2' }), {
      target: { value: '201' },
    })
    expect(screen.getByRole('alert')).toHaveTextContent('breakpoint out of range')
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(putBody).toBeNull()
  })

  it('shows an inline error when adding a ring at the cap repeats 200', async () => {
    currentMeta = {
      ...defaultMeta,
      bullseye: { defaultChart: { rings: 2, breakpoints: [190, 199] } },
      platform: {
        assistantMcp: false,
        assistantMcpOperator: false,
        assistantMcpWrite: false,
        assistantMcpWritePerMinute: 300,
        assistantMcpWritePerDay: 0,
        assistantMcpDeactivatePerHour: 60,
        assistantMcpUserPerMinute: 300,
        assistantMcpIpPerMinute: 300,
        documentsReaperEnabled: true,
        careVisitWorkspace: false,
        patientIntakeViewEnabled: false,
      },
    }
    renderPage()
    await screen.findByRole('spinbutton', { name: 'Rings' })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Rings' }), { target: { value: '4' } })
    expect(screen.getByRole('spinbutton', { name: 'Breakpoint 3' })).toHaveValue(200)
    expect(screen.getByRole('spinbutton', { name: 'Breakpoint 4' })).toHaveValue(200)
    expect(screen.getByRole('alert')).toHaveTextContent('Breakpoints must be strictly increasing')
    expect(screen.getByRole('button', { name: 'Save settings' })).toBeDisabled()
  })

  it('keeps the environment badge when the chart is overridden', async () => {
    currentMeta = {
      ...defaultMeta,
      sources: { ...defaultMeta.sources, 'bullseye.defaultChart': 'env' },
    }
    renderPage()
    expect(await screen.findByText('Overridden by environment')).toBeInTheDocument()
  })

  it('shows an error when GET fails', async () => {
    server.use(
      http.get(`${testApiBase}/api/internal/platform-settings`, () =>
        HttpResponse.json(
          { type: '/problems/forbidden', title: 'Operator access required', status: 403 },
          { status: 403, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      ),
    )
    renderPage()
    await waitFor(() =>
      expect(screen.getByText('Could not load platform settings.')).toBeInTheDocument(),
    )
    expect(screen.queryByRole('button', { name: 'Save settings' })).not.toBeInTheDocument()
  })

  it('badges a field overridden by environment', async () => {
    currentMeta = {
      ...defaultMeta,
      suno: { ...defaultMeta.suno, pageDelayMs: 2000 },
      sources: { ...defaultMeta.sources, 'suno.pageDelayMs': 'env' },
    }
    renderPage()
    await waitFor(() => expect(screen.getByText('Overridden by environment')).toBeInTheDocument())
    expect(screen.getByRole('spinbutton', { name: 'Page delay (ms)' })).toHaveValue(2000)
  })

  it('sends careVisitWorkspace when toggled on and preserves stored true on unrelated edits', async () => {
    const user = userEvent.setup()
    renderPage()
    const toggle = (await screen.findByRole('checkbox', {
      name: 'Arrow Care visit workspace',
    })) as HTMLInputElement
    expect(toggle.checked).toBe(false)

    await user.click(toggle)
    expect(toggle.checked).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    await waitFor(() => expect(putBody).not.toBeNull())
    expect(
      (putBody as { platform?: { careVisitWorkspace?: boolean } }).platform?.careVisitWorkspace,
    ).toBe(true)

    // Subsequent unrelated edit while stored careVisitWorkspace is true preserves true.
    putBody = null
    const delayInput = screen.getByRole('spinbutton', { name: 'Page delay (ms)' })
    fireEvent.change(delayInput, { target: { value: '1250' } })
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    await waitFor(() => expect(putBody).not.toBeNull())
    expect(
      (putBody as { platform?: { careVisitWorkspace?: boolean } }).platform?.careVisitWorkspace,
    ).toBe(true)

    // Reset dialog clarifies that Arrow Care visit workspace keeps its stored setting (FLO268C-1).
    await user.click(screen.getByRole('button', { name: 'Reset to defaults' }))
    expect(
      await screen.findByText(/Arrow Care visit workspace keeps its stored setting/i),
    ).toBeInTheDocument()
  })

  it('QVR-247-AC30 / FLO247P-9 / RD247P-7: renders Visit-window refresh kill switch with verbatim copy, saves toggle, and warns on reset', async () => {
    const user = userEvent.setup()
    renderPage()
    const toggle = await screen.findByRole('checkbox', { name: 'Visit-window refresh' })
    expect(toggle).toBeChecked()
    expect(
      screen.getByText(
        'Partner API client, scheduled harvest caps and the 5-minute visit-window refresh. An in-flight harvest finishes on the values it started with. Turning off Visit-window refresh pauses only the 5-minute refresh and the visit-day intake pull; the 30-minute scheduled harvest keeps running.',
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'When on, practices with a visit starting in the next 2 hours, or that ended in the last 2 hours, get a Suno refresh every 5 minutes, plus a 6:00 AM Central catch-up on weekdays. This also covers the visit-day intake pull. Turning it off stops new refreshes from the next 5-minute tick, with no deploy. Intake then arrives with the scheduled sync, and the 30-minute harvest keeps running. Resetting all platform settings turns it back on.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Wave 1/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/QVR-247/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Tier 2/i)).not.toBeInTheDocument()

    await user.click(toggle)
    expect(toggle).not.toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    await waitFor(() => expect(putBody).not.toBeNull())
    expect(putBody).toMatchObject({
      suno: { visitWindowRefreshEnabled: false },
    })

    await user.click(screen.getByRole('button', { name: 'Reset to defaults' }))
    expect(
      await screen.findByText(/including turning Visit-window refresh back on\./i),
    ).toBeInTheDocument()
  })

  it('QVR-45-FLAG-UI: displays the DB-only patient intake view switch and saves when toggled', async () => {
    const user = userEvent.setup()
    renderPage()
    const toggle = await screen.findByRole('checkbox', { name: 'Patient intake view' })
    expect(toggle).not.toBeChecked()
    // Several DB-only settings render this badge, so assert it is present rather than unique.
    expect(screen.getAllByText('DB only').length).toBeGreaterThanOrEqual(1)
    await user.click(toggle)
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    await waitFor(() => expect(putBody).not.toBeNull())
    expect(putBody).toMatchObject({
      platform: {
        patientIntakeViewEnabled: true,
      },
    })
  })

  it('QVR-45 rolling deploy: loads and saves when GET omits a key source, showing Default', async () => {
    const user = userEvent.setup()
    const partialSources = { ...defaultMeta.sources } as Record<string, string>
    delete partialSources['platform.patient_intake_view_enabled']
    const partialPlatform = { ...defaultMeta.platform } as Record<string, unknown>
    delete partialPlatform.patientIntakeViewEnabled

    server.use(
      http.get(`${testApiBase}/api/internal/platform-settings`, () =>
        HttpResponse.json({
          ...defaultMeta,
          platform: partialPlatform,
          sources: partialSources,
        }),
      ),
    )

    renderPage()
    const toggle = await screen.findByRole('checkbox', { name: 'Patient intake view' })
    expect(toggle).not.toBeChecked()
    const field = toggle.closest('[data-slot="field"]') ?? toggle.parentElement?.parentElement
    expect(field?.textContent).toContain('Default')

    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    await waitFor(() => expect(putBody).not.toBeNull())
  })
})
