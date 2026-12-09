import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type { EquipmentResponse, LocationResponse } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'

export const PINNED_NOW = new Date('2026-06-15T12:00:00.000Z')
const TS = '2025-01-01T00:00:00.000Z'

export function expectedUtcShortDate(iso: string): string {
  return new Date(`${iso}T00:00:00.000Z`).toLocaleDateString(undefined, {
    dateStyle: 'short',
    timeZone: 'UTC',
  })
}

export function makeLocation(
  partial: Partial<LocationResponse> & Pick<LocationResponse, 'id' | 'slug' | 'name'>,
): LocationResponse {
  return {
    orgId: 10,
    ownerOrgSlug: 'hub',
    ownerName: 'Hub Practice',
    ownerEhrSystem: null,
    ownerEhrPracticeId: null,
    type: 'physical',
    addressLine1: '100 Main St',
    addressLine2: null,
    city: 'Austin',
    state: 'TX',
    postalCode: '78701',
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
    createdAt: TS,
    updatedAt: TS,
    ...partial,
  }
}

export function makeEquipment(
  partial: Partial<EquipmentResponse> & Pick<EquipmentResponse, 'id' | 'slug'>,
): EquipmentResponse {
  return {
    orgId: 10,
    ownerOrgSlug: 'hub',
    ownerName: 'Hub Practice',
    category: 'audiology',
    equipmentType: 'audiometer',
    make: 'Interacoustics',
    model: 'AD629',
    serialNumber: null,
    purchaseCostCents: null,
    currentValueCents: null,
    purchaseDate: null,
    warrantyExpiration: null,
    condition: null,
    isSpare: false,
    notes: null,
    calibrationDate: null,
    calibrationDueDate: null,
    assignedToUserSlug: null,
    locationSlugs: ['hub-main'],
    deactivatedAt: null,
    createdAt: TS,
    updatedAt: TS,
    ...partial,
  }
}

export const locationsFixture: LocationResponse[] = [
  makeLocation({
    id: 1,
    slug: 'hub-main',
    name: 'Hub Main',
    operatingUnitSlug: 'midwest',
    tagSlugs: ['ohio'],
  }),
  makeLocation({
    id: 2,
    slug: 'hub-east',
    name: 'Hub East',
    operatingUnitSlug: 'south',
    tagSlugs: ['texas'],
  }),
]

export const practiceSessionResult = {
  data: {
    principal: {
      id: 1,
      slug: 'user-1',
      email: 'a@b.com',
      firstName: 'A',
      lastName: 'B',
      orgId: 10,
      orgSlug: 'hub',
      orgType: 2,
      isAdmin: true,
      isProvider: false,
      cognitoSub: null,
      canAccessPhi: true,
      homeUserId: 1,
      homeOrgId: 10,
      homeOrgType: 2,
      homeIsAdmin: true,
      operationalScopeOrgCount: 1,
    },
    impersonation: null,
  },
  isLoading: false,
  isError: false,
}

export function createEquipmentTestServer() {
  return setupServer(
    http.get(`${testApiBase}/api/equipment`, () => HttpResponse.json([])),
    http.get(`${testApiBase}/api/locations`, () => HttpResponse.json(locationsFixture)),
    http.get(`${testApiBase}/api/operating-units`, () =>
      HttpResponse.json([
        {
          id: 1,
          slug: 'midwest',
          orgId: 10,
          ownerOrgSlug: 'hub',
          ownerName: 'Hub Practice',
          ownerEhrSystem: null,
          ownerEhrPracticeId: null,
          name: 'Midwest Region',
          code: 'MW',
          kind: 'leaf',
          memberLeafUnits: [],
          memberLocations: [],
          deactivatedAt: null,
          createdAt: TS,
          updatedAt: TS,
        },
        {
          id: 2,
          slug: 'south',
          orgId: 10,
          ownerOrgSlug: 'hub',
          ownerName: 'Hub Practice',
          ownerEhrSystem: null,
          ownerEhrPracticeId: null,
          name: 'South Region',
          code: 'SO',
          kind: 'leaf',
          memberLeafUnits: [],
          memberLocations: [],
          deactivatedAt: null,
          createdAt: TS,
          updatedAt: TS,
        },
      ]),
    ),
    http.get(`${testApiBase}/api/location-tags`, () =>
      HttpResponse.json([
        {
          id: 1,
          slug: 'ohio',
          orgId: 10,
          ownerOrgSlug: 'hub',
          ownerName: 'Hub Practice',
          ownerEhrSystem: null,
          ownerEhrPracticeId: null,
          name: 'Ohio market',
          deactivatedAt: null,
          createdAt: TS,
          updatedAt: TS,
        },
        {
          id: 2,
          slug: 'texas',
          orgId: 10,
          ownerOrgSlug: 'hub',
          ownerName: 'Hub Practice',
          ownerEhrSystem: null,
          ownerEhrPracticeId: null,
          name: 'Texas market',
          deactivatedAt: null,
          createdAt: TS,
          updatedAt: TS,
        },
      ]),
    ),
    http.get(`${testApiBase}/api/ops-scope/practices`, () =>
      HttpResponse.json({
        practices: [
          {
            orgId: 10,
            orgSlug: 'hub',
            name: 'Hub Practice',
            ehrSystem: null,
            ehrPracticeId: null,
            isSelf: true,
          },
        ],
        selfOrgId: 10,
        selfOrgSlug: 'hub',
        selfName: 'Hub Practice',
        canOwnNetworkScope: false,
        operationalScopeOrgCount: 1,
      }),
    ),
    http.get(`${testApiBase}/api/documents`, () => HttpResponse.json([])),
    http.get(`${testApiBase}/api/external-credentials`, () => HttpResponse.json([])),
    http.get(`${testApiBase}/api/users`, () => HttpResponse.json([])),
    http.get(`${testApiBase}/api/cdr/ehr-users`, () => HttpResponse.json([])),
  )
}

export function renderEquipmentView(ui: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

export function getRowByItemName(table: HTMLElement, itemName: string): HTMLElement {
  const row = within(table)
    .getAllByRole('row')
    .slice(1)
    .find((r) => within(r).queryByText(itemName) != null)
  if (row == null) throw new Error(`Row not found: ${itemName}`)
  return row
}

export function getCalibrationCell(row: HTMLElement): HTMLElement {
  return within(row).getAllByRole('cell')[2]!
}

export function getOrderedItemNames(table: HTMLElement): string[] {
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[0]!.textContent ?? '')
}
