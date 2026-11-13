import { OrgOverviewPanel } from '@/components/admin/orgs/OrgOverviewPanel'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { OrgResponse } from '@quiver/types'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

const org: OrgResponse = {
  id: 1,
  slug: 'acme',
  name: 'Acme',
  type: 2,
  isHipaaCe: false,
  ehrSystem: null,
  ehrPracticeId: null,
  isPracticeGroup: false,
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

const server = setupServer(
  http.get(`${testApiBase}/api/org-relationships`, () => HttpResponse.json([])),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('OrgOverviewPanel', () => {
  it('deactivate dialog says relationships do not come back', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgOverviewPanel org={org} showHipaaBaBadge={false} />, {
      path: '/panel',
      initialEntries: ['/panel'],
    })
    await user.click(screen.getByRole('button', { name: 'Deactivate' }))
    expect(
      await screen.findByText(
        "Members lose access and all of this organization's relationships end. Reactivating it won't bring them back; an operator re-adds each one.",
      ),
    ).toBeInTheDocument()
  })
})
