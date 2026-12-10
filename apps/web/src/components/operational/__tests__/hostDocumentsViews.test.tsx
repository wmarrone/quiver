import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { DocumentsPanel } from '@/components/operational/DocumentsPanel'
import { VendorContractList } from '@/components/operational/VendorContractList'
import OperationalLocationDetailRoute from '@/routes/operational/locations/[slug]'
import { practiceSessionResult } from '@/components/operational/__tests__/equipmentTestFixtures'
import type { DocumentResponse, LocationResponse, VendorContractResponse } from '@quiver/types'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockSessionQuery, mockActiveOrgName } = vi.hoisted(() => ({
  mockSessionQuery: vi.fn(),
  mockActiveOrgName: vi.fn(() => 'Arrow Network'),
}))

vi.mock('@/hooks/useSession', () => ({ useSessionQuery: () => mockSessionQuery() }))
vi.mock('@/hooks/useActiveOrgName', () => ({ useActiveOrgName: () => mockActiveOrgName() }))

function makeDoc(
  partial: Partial<DocumentResponse> &
    Pick<DocumentResponse, 'slug' | 'title' | 'hostType' | 'hostSlug'>,
): DocumentResponse {
  return {
    id: 1,
    orgId: 20,
    hostLabel: 'Host',
    documentType: 'contract',
    fileName: `${partial.slug}.pdf`,
    contentType: 'application/pdf',
    byteSize: 2048,
    status: 'stored',
    notes: null,
    uploadedByUserSlug: 'u-1',
    deactivatedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...partial,
  }
}

function makeContract(
  partial: Partial<VendorContractResponse> &
    Pick<VendorContractResponse, 'slug' | 'documentCount' | 'hasPendingDocument'>,
): VendorContractResponse {
  return {
    id: 1,
    orgId: 20,
    ownerOrgSlug: 'child-prac',
    ownerName: 'Child Practice',
    scope: 'practice',
    locationSlug: null,
    vendorSlug: 'v-1',
    vendorName: 'Clinic Supply',
    vendorDeactivated: false,
    contactSlug: null,
    contactName: null,
    contactTitle: null,
    contactDeactivated: false,
    contractType: 'rent',
    contractTypeUnknown: null,
    insuranceType: null,
    insuranceTypeUnknown: null,
    description: partial.slug,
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
    deactivatedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...partial,
  }
}

const childLocation: LocationResponse = {
  id: 50,
  slug: 'loc-child-1',
  orgId: 20,
  ownerOrgSlug: 'child-prac',
  ownerName: 'Child Practice',
  ownerEhrSystem: null,
  ownerEhrPracticeId: null,
  operatingUnitSlug: null,
  tagSlugs: [],
  name: 'Child Tulsa Clinic',
  type: 'physical',
  clinicType: null,
  operationalStatus: 'open',
  tenure: null,
  hasMortgage: null,
  occupiedSince: null,
  operatingSchedule: null,
  squareFootage: null,
  treatmentRoomCount: null,
  addressLine1: '100 Main St',
  addressLine2: null,
  city: 'Tulsa',
  state: 'OK',
  postalCode: '74101',
  country: 'US',
  phone: null,
  phoneExt: null,
  phoneType: null,
  email: null,
  fax: null,
  website: null,
  taxId: null,
  internalCode: null,
  timeZone: null,
  acquiredDate: null,
  hours: [],
  openedOn: null,
  deactivatedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const server = setupServer(
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([childLocation])),
  http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/location-tags`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/vendors`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/contacts`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/ops-licenses`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/equipment`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/ops-scope/practices`, () =>
    HttpResponse.json({
      practices: [],
      selfOrgId: 10,
      selfOrgSlug: 'net-1',
      selfOrgName: 'Arrow Network',
    }),
  ),
  http.get(`${testApiBase}/api/ops-scope/assignable-master-data`, () =>
    HttpResponse.json({
      ownerOrgSlug: 'net-1',
      ownerName: 'Arrow Network',
      vendors: [],
      contacts: [],
      canCreateInline: true,
    }),
  ),
  http.get(`${testApiBase}/api/org-profile/assignable-contacts`, () =>
    HttpResponse.json({
      ownerOrgSlug: 'net-1',
      ownerName: 'Arrow Network',
      vendors: [],
      contacts: [],
      canCreateInline: true,
    }),
  ),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
beforeEach(() => {
  mockSessionQuery.mockReturnValue(practiceSessionResult)
})
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('QVR-296-AC7a, AC8, AC9: host documents views and empty-state copy', () => {
  it('QVR-296-AC7a: VendorContractList count=2 opens DocumentsPanel showing 2 stored files; count=0 + pending shows Pending badge and 1 pending row', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/vendor-contracts`, () =>
        HttpResponse.json([
          makeContract({
            slug: 'vc-two',
            description: 'Two Files Lease',
            documentCount: 2,
            hasPendingDocument: false,
          }),
          makeContract({
            slug: 'vc-pend',
            description: 'Pending Only Lease',
            documentCount: 0,
            hasPendingDocument: true,
          }),
        ]),
      ),
      http.get(`${testApiBase}/api/documents`, ({ request }) => {
        const hostSlug = new URL(request.url).searchParams.get('hostSlug')
        if (hostSlug === 'vc-two') {
          return HttpResponse.json([
            makeDoc({
              slug: 'doc-1',
              title: 'Master Lease 2026',
              hostType: 'vendor_contract',
              hostSlug: 'vc-two',
            }),
            makeDoc({
              slug: 'doc-2',
              title: 'Addendum A',
              hostType: 'vendor_contract',
              hostSlug: 'vc-two',
            }),
          ])
        }
        if (hostSlug === 'vc-pend') {
          return HttpResponse.json([
            makeDoc({
              slug: 'doc-3',
              title: 'Draft Renewal',
              hostType: 'vendor_contract',
              hostSlug: 'vc-pend',
              status: 'pending',
            }),
          ])
        }
        return HttpResponse.json([])
      }),
    )

    renderWithProviders(<VendorContractList />)
    const table = await screen.findByRole('table', { name: 'Contracts' })
    await waitFor(() => expect(within(table).getByText('Two Files Lease')).toBeInTheDocument())

    const twoRow = within(table).getByText('Two Files Lease').closest('tr')!
    expect(within(twoRow).getByText('2')).toBeInTheDocument()
    await user.click(within(twoRow).getByRole('button', { name: 'Docs' }))
    const sheet1 = await screen.findByRole('dialog')
    expect(await within(sheet1).findByText('Master Lease 2026')).toBeInTheDocument()
    expect(within(sheet1).getByText('Addendum A')).toBeInTheDocument()
    await user.keyboard('{Escape}')

    const pendRow = within(table).getByText('Pending Only Lease').closest('tr')!
    expect(within(pendRow).getByText('0')).toBeInTheDocument()
    expect(within(pendRow).getByText('Pending')).toBeInTheDocument()
    await user.click(within(pendRow).getByRole('button', { name: 'Docs' }))
    const sheet2 = await screen.findByRole('dialog')
    expect(await within(sheet2).findByText('Draft Renewal')).toBeInTheDocument()
    expect(within(sheet2).getByText('Pending')).toBeInTheDocument()
  })

  it('QVR-296-AC8: DocumentsPanel shows "No documents yet." and keeps the upload drop area in both inline and sheet modes', async () => {
    server.use(http.get(`${testApiBase}/api/documents`, () => HttpResponse.json([])))

    const inlineView = renderWithProviders(
      <DocumentsPanel
        inline
        hostType="vendor_contract"
        hostSlug="vc-empty"
        hostLabel="Empty Contract"
      />,
    )
    expect(await screen.findByText('No documents yet.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /upload a document/i })).toBeInTheDocument()
    inlineView.unmount()

    renderWithProviders(
      <DocumentsPanel
        open
        onOpenChange={() => {}}
        hostType="vendor_contract"
        hostSlug="vc-empty"
        hostLabel="Empty Contract"
      />,
    )
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('No documents yet.')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /upload a document/i })).toBeInTheDocument()
  })

  it('QVR-296-AC9: child location detail page shows "Docs (N)" button and document table matching child view', async () => {
    server.use(
      http.get(`${testApiBase}/api/locations/loc-child-1`, () => HttpResponse.json(childLocation)),
      http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json([])),
      http.get(`${testApiBase}/api/documents`, ({ request }) => {
        const params = new URL(request.url).searchParams
        if (params.get('hostType') === 'location' && params.get('hostSlug') === 'loc-child-1') {
          return HttpResponse.json([
            makeDoc({
              slug: 'ld-1',
              title: 'Fire Inspection Cert',
              hostType: 'location',
              hostSlug: 'loc-child-1',
            }),
            makeDoc({
              slug: 'ld-2',
              title: 'Floor Plan PDF',
              hostType: 'location',
              hostSlug: 'loc-child-1',
              status: 'pending',
            }),
          ])
        }
        return HttpResponse.json([])
      }),
    )

    renderWithProviders(<OperationalLocationDetailRoute />, {
      initialEntries: ['/operational/locations/loc-child-1'],
      path: '/operational/locations/:slug',
    })

    expect(await screen.findByRole('button', { name: 'Docs (2)' })).toBeInTheDocument()
    expect(await screen.findByText('Fire Inspection Cert')).toBeInTheDocument()
    expect(screen.getByText('Floor Plan PDF')).toBeInTheDocument()
  })
})
