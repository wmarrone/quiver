import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type { FeatureAccessDefaultsPayload } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { DefaultsEditor } from './DefaultsEditor'

let storedDefaults: FeatureAccessDefaultsPayload = {
  featureDefaults: [
    { orgType: 1, roleKey: 'org_admin', featureKey: 'vcp.calculator', enabled: true },
    { orgType: 1, roleKey: 'org_user', featureKey: 'vcp.calculator', enabled: true },
    { orgType: 1, roleKey: 'org_user', featureKey: 'operational.facilities.manage', enabled: true },
    { orgType: 1, roleKey: 'practice_manager', featureKey: 'vcp.calculator', enabled: true },
    {
      orgType: 1,
      roleKey: 'practice_manager',
      featureKey: 'operational.facilities.manage',
      enabled: true,
    },
    { orgType: 1, roleKey: 'practice_provider', featureKey: 'vcp.calculator', enabled: true },
    { orgType: 1, roleKey: 'practice_pcc', featureKey: 'vcp.calculator', enabled: true },
  ],
}
const savedPayloads: FeatureAccessDefaultsPayload[] = []

const server = setupServer(
  http.get(`${testApiBase}/api/internal/feature-access/defaults`, () =>
    HttpResponse.json(storedDefaults),
  ),
  http.put(`${testApiBase}/api/internal/feature-access/defaults`, async ({ request }) => {
    const body = (await request.json()) as FeatureAccessDefaultsPayload
    savedPayloads.push(body)
    storedDefaults = body
    return new HttpResponse(null, { status: 204 })
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  savedPayloads.length = 0
})
afterAll(() => server.close())

describe('DefaultsEditor (QVR-261-AC7)', () => {
  it('renders both Network and Practice group column groups and preserves both role sets on Save defaults', async () => {
    const user = userEvent.setup()
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    render(
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <DefaultsEditor />
        </QueryClientProvider>
      </ApiClientProvider>,
    )

    expect((await screen.findAllByText('Practice group')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Network').length).toBeGreaterThan(0)

    // Toggle the first "Facilities & Locations for Provider" switch (Practice group comes before practices)
    const providerSwitches = await screen.findAllByRole('switch', {
      name: /for Provider$/i,
    })
    const facilitiesProviderSwitch = providerSwitches.find((el) =>
      /facilities|locations/i.test(el.getAttribute('aria-label') ?? ''),
    )
    expect(facilitiesProviderSwitch).toBeDefined()
    await user.click(facilitiesProviderSwitch!)

    const saveBtn = screen.getByRole('button', { name: /save defaults/i })
    await waitFor(() => expect(saveBtn).toBeEnabled())
    await user.click(saveBtn)

    await waitFor(() => expect(savedPayloads).toHaveLength(1))
    const networkRows = savedPayloads[0]!.featureDefaults.filter((r) => r.orgType === 1)
    expect(networkRows).toEqual(
      expect.arrayContaining([
        { orgType: 1, roleKey: 'org_admin', featureKey: 'vcp.calculator', enabled: true },
        { orgType: 1, roleKey: 'org_user', featureKey: 'vcp.calculator', enabled: true },
        {
          orgType: 1,
          roleKey: 'org_user',
          featureKey: 'operational.facilities.manage',
          enabled: true,
        },
        {
          orgType: 1,
          roleKey: 'practice_manager',
          featureKey: 'operational.facilities.manage',
          enabled: true,
        },
        {
          orgType: 1,
          roleKey: 'practice_provider',
          featureKey: 'operational.facilities.manage',
          enabled: true,
        },
        {
          orgType: 1,
          roleKey: 'practice_pcc',
          featureKey: 'operational.facilities.manage',
          enabled: false,
        },
      ]),
    )
  })
})
