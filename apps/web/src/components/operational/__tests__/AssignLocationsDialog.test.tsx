import { AssignLocationsDialog } from '@/components/operational/AssignLocationsDialog'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import type { LocationResponse } from '@quiver/types'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

function loc(
  partial: Partial<LocationResponse> & Pick<LocationResponse, 'slug' | 'name'>,
): LocationResponse {
  return {
    id: 1,
    orgId: 1,
    ownerOrgSlug: 'acme',
    ownerName: 'Acme',
    ownerEhrSystem: null,
    ownerEhrPracticeId: null,
    type: 'physical',
    addressLine1: null,
    addressLine2: null,
    city: 'Austin',
    state: 'TX',
    postalCode: null,
    country: 'US',
    phone: null,
    phoneExt: null,
    phoneType: null,
    email: null,
    clinicType: null,
    fax: null,
    website: null,
    taxId: null,
    squareFootage: null,
    treatmentRoomCount: null,
    internalCode: null,
    timeZone: null,
    tenure: null,
    hasMortgage: null,
    occupiedSince: null,
    operatingSchedule: null,
    operationalStatus: null,
    acquiredDate: null,
    hours: [],
    openedOn: null,
    operatingUnitSlug: null,
    tagSlugs: [],
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...partial,
  }
}

const main = loc({ slug: 'main', name: 'Main Clinic', operatingUnitSlug: null })
const east = loc({ slug: 'east', name: 'East Clinic', operatingUnitSlug: 'other' })

const patches: { slug: string; body: unknown }[] = []

const server = setupServer(
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([main, east])),
  http.get(`${testApiBase}/api/operating-units`, () =>
    HttpResponse.json([
      {
        id: 1,
        slug: 'core',
        orgId: 1,
        ownerOrgSlug: 'acme',
        ownerName: 'Acme',
        ownerEhrSystem: null,
        ownerEhrPracticeId: null,
        name: 'Core',
        code: null,
        deactivatedAt: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
      {
        id: 2,
        slug: 'other',
        orgId: 1,
        ownerOrgSlug: 'acme',
        ownerName: 'Acme',
        ownerEhrSystem: null,
        ownerEhrPracticeId: null,
        name: 'Other unit',
        code: null,
        deactivatedAt: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ]),
  ),
  http.patch(`${testApiBase}/api/locations/:slug`, async ({ params, request }) => {
    const body = await request.json()
    patches.push({ slug: String(params.slug), body })
    return HttpResponse.json(main)
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  patches.length = 0
  server.resetHandlers()
})
afterAll(() => server.close())

describe('AssignLocationsDialog', () => {
  it('assigns a location to an operating unit and moves one from another unit', async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <AssignLocationsDialog
        open
        onOpenChange={() => {}}
        mode="operating_unit"
        unitSlug="core"
        unitName="Core"
        ownerPracticeSlug="acme"
      />,
      {
        path: '/admin/orgs/:slug/operating-units/:unitSlug',
        initialEntries: ['/admin/orgs/acme/operating-units/core'],
      },
    )

    await waitFor(() => expect(screen.getByText('Main Clinic')).toBeInTheDocument())
    expect(screen.getByText('Currently in Other unit')).toBeInTheDocument()
    expect(screen.getByText('Unassigned')).toBeInTheDocument()

    await user.click(screen.getByRole('checkbox', { name: /Main Clinic/ }))
    await user.click(screen.getByRole('checkbox', { name: /East Clinic/ }))
    await user.click(screen.getByRole('button', { name: 'Save assignments' }))

    await waitFor(() => expect(patches.length).toBe(2))
    expect(patches).toEqual(
      expect.arrayContaining([
        { slug: 'main', body: { operatingUnitSlug: 'core' } },
        { slug: 'east', body: { operatingUnitSlug: 'core' } },
      ]),
    )
  })
})
