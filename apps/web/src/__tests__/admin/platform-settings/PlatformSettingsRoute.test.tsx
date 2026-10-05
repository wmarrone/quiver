import AdminPlatformSettingsRoute from '@/routes/admin/platform-settings/index'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import type { PlatformSettingsMetaPayload } from '@quiver/types'
import { screen, waitFor } from '@testing-library/react'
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
    'workQueue.maxConcurrentHeavy': 'default',
    'noahEs.maxConcurrentEventDrains': 'default',
    'noahEs.eventCatchUpOrgBatch': 'default',
    'noahEs.maxConcurrentCollapses': 'default',
    'noahEs.eventBurstCollapseThreshold': 'default',
    'noahEs.eventDrainClaimBatch': 'default',
    'noahEs.webhookMaxPerConnectionHour': 'default',
    'noahEs.eventBacklogAlarmSeconds': 'default',
    'noahEs.subscriptionCheckIntervalMinutes': 'default',
  },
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
        'workQueue.maxConcurrentHeavy': 'database',
        'noahEs.maxConcurrentEventDrains': 'database',
        'noahEs.eventCatchUpOrgBatch': 'database',
        'noahEs.maxConcurrentCollapses': 'database',
        'noahEs.eventBurstCollapseThreshold': 'database',
        'noahEs.eventDrainClaimBatch': 'database',
        'noahEs.webhookMaxPerConnectionHour': 'database',
        'noahEs.eventBacklogAlarmSeconds': 'database',
        'noahEs.subscriptionCheckIntervalMinutes': 'database',
      },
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
    })
    await waitFor(() => expect(screen.getAllByText('Database').length).toBeGreaterThan(0))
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
})
