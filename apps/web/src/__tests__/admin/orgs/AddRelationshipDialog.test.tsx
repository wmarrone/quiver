import { AddRelationshipDialog } from '@/components/admin/orgs/AddRelationshipDialog'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { OrgResponse } from '@quiver/types'

const portfolioCode = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const networkType = ORG_TYPE_BY_KEY.get('network')!.code
const audType = ORG_TYPE_BY_KEY.get('aud_practice')!.code

const currentNet: OrgResponse = {
  id: 100,
  slug: 'net1',
  name: 'Net One',
  type: networkType,
  isHipaaCe: false,
  ehrSystem: null,
  ehrPracticeId: null,
  isPracticeGroup: false,
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

const practiceOwned: OrgResponse = {
  id: 201,
  slug: 'p-owned',
  name: 'Owned Practice',
  type: audType,
  isHipaaCe: true,
  ehrSystem: null,
  ehrPracticeId: null,
  isPracticeGroup: false,
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

const practiceFree: OrgResponse = {
  id: 202,
  slug: 'p-free',
  name: 'Free Practice',
  type: audType,
  isHipaaCe: true,
  ehrSystem: null,
  ehrPracticeId: null,
  isPracticeGroup: false,
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

const preset = {
  id: 'out:portfolio',
  title: 'Add practice to portfolio',
  contextCode: portfolioCode,
  direction: 'outgoing' as const,
}

const server = setupServer(
  http.get(`${testApiBase}/api/org-relationships`, ({ request }) => {
    const u = new URL(request.url)
    expect(u.searchParams.get('context')).toBe(String(portfolioCode))
    return HttpResponse.json([
      {
        id: 1,
        slug: 'rel1',
        sourceOrgId: 99,
        targetOrgId: practiceOwned.id,
        context: portfolioCode,
        isHipaaBa: false,
        metadata: null,
        deactivatedAt: null,
        createdAt: '2025-01-02T00:00:00.000Z',
        updatedAt: '2025-01-02T00:00:00.000Z',
      },
    ])
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('AddRelationshipDialog', () => {
  it('hides practices already in a portfolio when adding outgoing portfolio from network', async () => {
    const onOpenChange = vi.fn()
    renderWithProviders(
      <AddRelationshipDialog
        preset={preset}
        onOpenChange={onOpenChange}
        currentOrg={currentNet}
        orgDirectory={[currentNet, practiceOwned, practiceFree]}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText('Free Practice')).toBeInTheDocument()
      expect(screen.queryByText('Owned Practice')).not.toBeInTheDocument()
    })
  })
})
