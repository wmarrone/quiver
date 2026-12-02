import { testApiBase } from '@/__tests__/test-utils'
import { VendorSelect } from '@/components/operational/VendorSelect'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type { AssignableMasterDataResponse, VendorResponse } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { useState, type ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const existingVendors: VendorResponse[] = [
  {
    id: 1,
    slug: 'vd-acme',
    orgId: 10,
    name: 'Acme HVAC',
    website: null,
    phone: null,
    phoneExt: null,
    addressLine1: null,
    addressLine2: null,
    city: null,
    state: null,
    postalCode: null,
    country: 'US',
    notes: null,
    defaultContactSlug: null,
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 2,
    slug: 'vd-beta',
    orgId: 10,
    name: 'Beta Utilities',
    website: null,
    phone: null,
    phoneExt: null,
    addressLine1: null,
    addressLine2: null,
    city: null,
    state: null,
    postalCode: null,
    country: 'US',
    notes: null,
    defaultContactSlug: null,
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
]

let vendorsState = [...existingVendors]

const server = setupServer(
  http.get(`${testApiBase}/api/vendors`, () => HttpResponse.json(vendorsState)),
  http.get(`${testApiBase}/api/contacts`, () => HttpResponse.json([])),
  http.post(`${testApiBase}/api/vendors`, async ({ request }) => {
    const body = (await request.json()) as { name: string }
    const created: VendorResponse = {
      id: 99,
      slug: 'vd-new',
      orgId: 10,
      name: body.name,
      website: null,
      phone: null,
      phoneExt: null,
      addressLine1: null,
      addressLine2: null,
      city: null,
      state: null,
      postalCode: null,
      country: 'US',
      notes: null,
      defaultContactSlug: null,
      deactivatedAt: null,
      createdAt: '2025-06-01T00:00:00.000Z',
      updatedAt: '2025-06-01T00:00:00.000Z',
    }
    vendorsState = [...vendorsState, created]
    return HttpResponse.json(created, { status: 201 })
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  vendorsState = [...existingVendors]
})
afterAll(() => server.close())

function Harness({ onChange }: { onChange?: (slug: string) => void }) {
  const [value, setValue] = useState('')
  return (
    <VendorSelect
      value={value}
      onChange={(slug) => {
        setValue(slug)
        onChange?.(slug)
      }}
      placeholder="Select vendor"
    />
  )
}

function renderSelect(ui: ReactNode) {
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

describe('VendorSelect', () => {
  it('filters vendors by typed query', async () => {
    const user = userEvent.setup()
    renderSelect(<Harness />)

    const input = await screen.findByPlaceholderText('Select vendor')
    await user.click(input)

    expect(await screen.findByText('Acme HVAC')).toBeInTheDocument()
    expect(screen.getByText('Beta Utilities')).toBeInTheDocument()

    await user.type(input, 'Acme')
    await waitFor(() => {
      expect(screen.getByText('Acme HVAC')).toBeInTheDocument()
      expect(screen.queryByText('Beta Utilities')).not.toBeInTheDocument()
    })
  })

  it('shows the name with a deactivated marker for a deactivated current value', async () => {
    vendorsState = [
      ...existingVendors,
      {
        id: 3,
        slug: 'vd-old',
        orgId: 10,
        name: 'Old Vendor Co',
        website: null,
        phone: null,
        phoneExt: null,
        addressLine1: null,
        addressLine2: null,
        city: null,
        state: null,
        postalCode: null,
        country: 'US',
        notes: null,
        defaultContactSlug: null,
        deactivatedAt: '2025-03-01T00:00:00.000Z',
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-03-01T00:00:00.000Z',
      },
    ]

    function Preselected() {
      const [value, setValue] = useState('vd-old')
      return <VendorSelect value={value} onChange={setValue} placeholder="Select vendor" />
    }

    renderSelect(<Preselected />)

    const input = await screen.findByPlaceholderText('Select vendor')
    await waitFor(() => {
      expect(input).toHaveValue('Old Vendor Co (deactivated)')
    })
    expect(input).not.toHaveValue('vd-old')
  })

  it('names a current vendor outside the loaded list from the record label, not the slug', async () => {
    renderSelect(
      <VendorSelect
        value="vd-child-only"
        onChange={() => {}}
        currentLabel="Child Lease Co"
        placeholder="Select vendor"
      />,
    )

    const input = await screen.findByPlaceholderText('Select vendor')
    await waitFor(() => expect(input).toHaveValue('Child Lease Co'))
  })

  it('shows Unknown vendor rather than the slug when no label is available', async () => {
    renderSelect(
      <VendorSelect value="vd-missing" onChange={() => {}} placeholder="Select vendor" />,
    )

    const input = await screen.findByPlaceholderText('Select vendor')
    await waitFor(() => expect(input).toHaveValue('Unknown vendor'))
  })

  it('does not offer deactivated vendors as new selections', async () => {
    const user = userEvent.setup()
    vendorsState = [
      ...existingVendors,
      {
        id: 3,
        slug: 'vd-old',
        orgId: 10,
        name: 'Old Vendor Co',
        website: null,
        phone: null,
        phoneExt: null,
        addressLine1: null,
        addressLine2: null,
        city: null,
        state: null,
        postalCode: null,
        country: 'US',
        notes: null,
        defaultContactSlug: null,
        deactivatedAt: '2025-03-01T00:00:00.000Z',
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-03-01T00:00:00.000Z',
      },
    ]

    renderSelect(<Harness />)

    const input = await screen.findByPlaceholderText('Select vendor')
    await user.click(input)

    expect(await screen.findByText('Acme HVAC')).toBeInTheDocument()
    expect(screen.queryByText('Old Vendor Co')).not.toBeInTheDocument()
  })

  it('creates a vendor inline and selects the new slug', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    renderSelect(<Harness onChange={onChange} />)

    const input = await screen.findByPlaceholderText('Select vendor')
    await user.click(input)
    await user.type(input, 'Gamma Power')

    await user.click(screen.getByRole('button', { name: /Add new vendor/i }))

    expect(await screen.findByRole('heading', { name: /Add vendor/i })).toBeInTheDocument()
    const nameInput = screen.getByLabelText(/^Name$/i)
    expect(nameInput).toHaveValue('Gamma Power')

    await user.click(screen.getByRole('button', { name: /Create vendor/i }))

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith('vd-new')
    })
  })
})

describe('VendorSelect with a record owner source', () => {
  const childList = (canCreateInline: boolean): AssignableMasterDataResponse => ({
    ownerOrgSlug: 'child',
    ownerName: 'Child Practice',
    vendors: [{ slug: 'vd-child', name: 'Child Lease Co' }],
    contacts: [],
    canCreateInline,
  })

  function useOwnerList(body: AssignableMasterDataResponse | null) {
    const seen = { directory: 0, picker: [] as string[] }
    server.use(
      http.get(`${testApiBase}/api/vendors`, () => {
        seen.directory += 1
        return HttpResponse.json(vendorsState)
      }),
      http.get(`${testApiBase}/api/ops-scope/assignable-master-data`, ({ request }) => {
        seen.picker.push(new URL(request.url).search)
        return body == null
          ? HttpResponse.json({ title: 'Not found', status: 404 }, { status: 404 })
          : HttpResponse.json(body)
      }),
    )
    return seen
  }

  it('QVR-178-WEB-01 offers the owner list, never the directory, and keeps the current label', async () => {
    const user = userEvent.setup()
    const seen = useOwnerList(childList(false))
    renderSelect(
      <VendorSelect
        value="vd-deactivated"
        onChange={() => {}}
        currentLabel="Old Lease Co (deactivated)"
        source={{ kind: 'record', ownerPracticeSlug: 'child' }}
        placeholder="Select vendor"
      />,
    )

    const input = await screen.findByPlaceholderText('Select vendor')
    await waitFor(() => expect(input).toHaveValue('Old Lease Co (deactivated)'))
    await user.click(input)
    expect(await screen.findByText('Child Lease Co')).toBeInTheDocument()
    expect(screen.queryByText('Acme HVAC')).not.toBeInTheDocument()
    expect(seen.picker).toEqual(['?ownerPracticeSlug=child'])
    expect(seen.directory).toBe(0)
  })

  it('QVR-178-WEB-02 hides inline create and names the owner when the caller cannot add there', async () => {
    const user = userEvent.setup()
    useOwnerList(childList(false))
    renderSelect(
      <VendorSelect
        value=""
        onChange={() => {}}
        source={{ kind: 'record', ownerPracticeSlug: 'child' }}
        placeholder="Select vendor"
      />,
    )
    await user.click(await screen.findByPlaceholderText('Select vendor'))
    expect(
      await screen.findByText(/Vendors for Child Practice are added at the practice/),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add new vendor/i })).not.toBeInTheDocument()
  })

  it('QVR-178-WEB-02 offers inline create when the caller can add for the owner', async () => {
    const user = userEvent.setup()
    useOwnerList(childList(true))
    renderSelect(
      <VendorSelect
        value=""
        onChange={() => {}}
        source={{ kind: 'record', ownerPracticeSlug: 'child' }}
        placeholder="Select vendor"
      />,
    )
    await user.click(await screen.findByPlaceholderText('Select vendor'))
    expect(await screen.findByRole('button', { name: /Add new vendor/i })).toBeInTheDocument()
  })

  it('QVR-178-WEB-06 shows an error and keeps the current label when the picker route is missing', async () => {
    const seen = useOwnerList(null)
    renderSelect(
      <VendorSelect
        value="vd-child"
        onChange={() => {}}
        currentLabel="Child Lease Co"
        source={{ kind: 'record', ownerPracticeSlug: 'child' }}
        placeholder="Select vendor"
      />,
    )
    expect(await screen.findByRole('status')).toHaveTextContent(/Couldn.t load vendors/)
    expect(screen.getByPlaceholderText('Select vendor')).toHaveValue('Child Lease Co')
    expect(seen.directory).toBe(0)
  })
})
