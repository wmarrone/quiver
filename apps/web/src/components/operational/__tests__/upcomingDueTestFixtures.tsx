import { testApiBase } from '@/__tests__/test-utils'
import {
  locationsFixture,
  makeLocation,
} from '@/components/operational/__tests__/equipmentTestFixtures'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type { OpsLicenseResponse, VendorContractResponse } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const TS = '2025-01-01T00:00:00.000Z'

export const emptyProfileFixture = {
  id: null,
  slug: null,
  orgId: 10,
  legalNames: [],
  dbaNames: [],
  taxId: null,
  entityStructure: null,
  yearFounded: null,
  hqAddressLine1: null,
  hqAddressLine2: null,
  hqCity: null,
  hqState: null,
  hqPostalCode: null,
  hqCountry: 'US',
  acquisitionDate: null,
  notes: null,
  ownerContactSlug: null,
  primaryContactSlug: null,
  deactivatedAt: null,
  createdAt: null,
  updatedAt: null,
}

export function makeContract(
  partial: Partial<VendorContractResponse> & Pick<VendorContractResponse, 'slug'>,
): VendorContractResponse {
  return {
    id: 1,
    orgId: 10,
    ownerOrgSlug: 'hub',
    ownerName: 'Hub Practice',
    scope: 'practice',
    locationSlug: null,
    vendorSlug: 'v-default',
    vendorName: 'Default Vendor',
    vendorDeactivated: false,
    contactSlug: null,
    contactName: null,
    contactTitle: null,
    contactDeactivated: false,
    contractType: 'rent',
    contractTypeUnknown: null,
    insuranceType: null,
    insuranceTypeUnknown: null,
    description: null,
    amountCents: null,
    billingFrequency: null,
    startDate: null,
    endDate: null,
    renewalDate: null,
    autoRenew: false,
    cancellationNoticeDays: null,
    accountNumber: null,
    portalUrl: null,
    status: 'active',
    notes: null,
    appliesToLocationSlugs: [],
    appliesToPracticeSlugs: [],
    documentCount: 0,
    hasPendingDocument: false,
    deactivatedAt: null,
    createdAt: TS,
    updatedAt: TS,
    ...partial,
  }
}

export function makeLicense(
  partial: Partial<OpsLicenseResponse> & Pick<OpsLicenseResponse, 'slug' | 'licenseNumber'>,
): OpsLicenseResponse {
  return {
    id: 1,
    orgId: 10,
    ownerOrgSlug: 'hub',
    ownerName: 'Hub Practice',
    scope: 'practice',
    locationSlug: null,
    licenseType: 'business_operating',
    licenseTypeUnknown: null,
    issuingAuthority: 'State Dept',
    issuedDate: null,
    expirationDate: null,
    renewalDate: null,
    status: 'active',
    contactSlug: null,
    contactName: null,
    contactTitle: null,
    contactDeactivated: false,
    portalUrl: null,
    notes: null,
    appliesToLocationSlugs: [],
    appliesToPracticeSlugs: [],
    deactivatedAt: null,
    createdAt: TS,
    updatedAt: TS,
    ...partial,
  }
}

export function createUpcomingDueTestServer() {
  const hubMain = locationsFixture[0] ?? makeLocation({ id: 1, slug: 'hub-main', name: 'Hub Main' })
  return setupServer(
    http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json([])),
    http.get(`${testApiBase}/api/ops-licenses`, () => HttpResponse.json([])),
    http.get(`${testApiBase}/api/equipment`, () => HttpResponse.json([])),
    http.get(`${testApiBase}/api/vendors`, () => HttpResponse.json([])),
    http.get(`${testApiBase}/api/contacts`, () => HttpResponse.json([])),
    http.get(`${testApiBase}/api/documents`, () => HttpResponse.json([])),
    http.get(`${testApiBase}/api/external-credentials`, () => HttpResponse.json([])),
    http.get(`${testApiBase}/api/org-profile`, () => HttpResponse.json(emptyProfileFixture)),
    http.get(`${testApiBase}/api/locations`, () => HttpResponse.json(locationsFixture)),
    http.get(`${testApiBase}/api/locations/:slug`, ({ params }) => {
      if (params.slug === 'hub-main') return HttpResponse.json(hubMain)
      return HttpResponse.json({ title: 'Not found' }, { status: 404 })
    }),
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
    http.get(`${testApiBase}/api/operating-units/:slug`, ({ params }) => {
      if (params.slug === 'midwest') {
        return HttpResponse.json({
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
        })
      }
      return HttpResponse.json({ title: 'Not found' }, { status: 404 })
    }),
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
      ]),
    ),
    http.get(`${testApiBase}/api/ops-scope/assignable-master-data`, () =>
      HttpResponse.json({
        ownerOrgSlug: 'hub',
        ownerName: 'Hub Practice',
        vendors: [],
        contacts: [],
        canCreateInline: true,
      }),
    ),
    http.get(`${testApiBase}/api/org-profile/assignable-contacts`, () =>
      HttpResponse.json({
        ownerOrgSlug: 'hub',
        ownerName: 'Hub Practice',
        vendors: [],
        contacts: [],
        canCreateInline: true,
      }),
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
            isSelf: false,
          },
        ],
        selfOrgId: 1,
        selfOrgSlug: 'net',
        selfName: 'Network',
        canOwnNetworkScope: true,
        operationalScopeOrgCount: 1,
      }),
    ),
    http.get(`${testApiBase}/api/users`, () => HttpResponse.json([])),
    http.get(`${testApiBase}/api/cdr/ehr-users`, () => HttpResponse.json([])),
  )
}

export function renderAtRoute(
  ui: ReactNode,
  { initialEntry = '/', path = '/' }: { initialEntry?: string; path?: string } = {},
) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path={path} element={ui} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

export function getHeaderLabels(table: HTMLElement): string[] {
  return within(table)
    .getAllByRole('columnheader')
    .map((th) => th.textContent?.trim() ?? '')
}

export function getColumnIndex(table: HTMLElement, headerTitle: string): number {
  const index = getHeaderLabels(table).indexOf(headerTitle)
  if (index === -1) {
    throw new Error(`Column header not found: ${headerTitle}`)
  }
  return index
}

export function getRowByText(table: HTMLElement, text: string): HTMLElement {
  const row = within(table)
    .getAllByRole('row')
    .slice(1)
    .find((r) => within(r).queryByText(text) != null)
  if (row == null) throw new Error(`Row not found containing text: ${text}`)
  return row
}

export function getCellInColumn(
  table: HTMLElement,
  row: HTMLElement,
  headerTitle: string,
): HTMLElement {
  return within(row).getAllByRole('cell')[getColumnIndex(table, headerTitle)]!
}
