import { testApiBase } from '@/__tests__/test-utils'
import { ContactSelect } from '@/components/operational/ContactSelect'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type { AssignableMasterDataResponse, ContactResponse } from '@quiver/types'
import { formatContactName } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { useState, type ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const existingContacts: ContactResponse[] = [
  {
    id: 1,
    slug: 'ct-alice',
    orgId: 10,
    prefix: null,
    firstName: 'Alice',
    lastName: 'Owner',
    suffix: null,
    displayName: 'Alice Owner',
    email: 'alice@example.com',
    phone: null,
    phoneExt: null,
    title: 'Owner',
    notes: null,
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 2,
    slug: 'ct-bob',
    orgId: 10,
    prefix: null,
    firstName: 'Bob',
    lastName: 'Manager',
    suffix: null,
    displayName: 'Bob Manager',
    email: null,
    phone: null,
    phoneExt: null,
    title: 'Manager',
    notes: null,
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
]

let contactsState = [...existingContacts]

const server = setupServer(
  http.get(`${testApiBase}/api/contacts`, () => HttpResponse.json(contactsState)),
  http.post(`${testApiBase}/api/contacts`, async ({ request }) => {
    const body = (await request.json()) as {
      prefix?: string | null
      firstName: string
      lastName: string
      suffix?: string | null
      title?: string | null
    }
    const created: ContactResponse = {
      id: 99,
      slug: 'ct-new',
      orgId: 10,
      prefix: body.prefix ?? null,
      firstName: body.firstName,
      lastName: body.lastName,
      suffix: body.suffix ?? null,
      displayName: formatContactName(body),
      email: null,
      phone: null,
      phoneExt: null,
      title: body.title ?? null,
      notes: null,
      deactivatedAt: null,
      createdAt: '2025-06-01T00:00:00.000Z',
      updatedAt: '2025-06-01T00:00:00.000Z',
    }
    contactsState = [...contactsState, created]
    return HttpResponse.json(created, { status: 201 })
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  contactsState = [...existingContacts]
})
afterAll(() => server.close())

function Harness({ onChange }: { onChange?: (slug: string) => void }) {
  const [value, setValue] = useState('')
  return (
    <ContactSelect
      value={value}
      onChange={(slug) => {
        setValue(slug)
        onChange?.(slug)
      }}
      placeholder="Select contact"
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

describe('ContactSelect', () => {
  it('filters contacts by typed query', async () => {
    const user = userEvent.setup()
    renderSelect(<Harness />)

    const input = await screen.findByPlaceholderText('Select contact')
    await user.click(input)

    expect(await screen.findByText('Alice Owner — Owner')).toBeInTheDocument()
    expect(screen.getByText('Bob Manager — Manager')).toBeInTheDocument()

    await user.type(input, 'Alice')
    await waitFor(() => {
      expect(screen.getByText('Alice Owner — Owner')).toBeInTheDocument()
      expect(screen.queryByText('Bob Manager — Manager')).not.toBeInTheDocument()
    })
  })

  it('creates a contact inline and selects the new slug', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    renderSelect(<Harness onChange={onChange} />)

    const input = await screen.findByPlaceholderText('Select contact')
    await user.click(input)
    await user.type(input, 'Carol')

    await user.click(screen.getByRole('button', { name: /Add new contact/i }))

    expect(await screen.findByRole('heading', { name: /Add contact/i })).toBeInTheDocument()
    const firstNameInput = screen.getByLabelText(/^First name$/i)
    expect(firstNameInput).toHaveValue('Carol')
    await user.type(screen.getByLabelText(/^Last name$/i), 'New')

    await user.click(screen.getByRole('button', { name: /Create contact/i }))

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith('ct-new')
    })
  })

  it('names a current contact outside the loaded list from the record label, not the slug', async () => {
    renderSelect(
      <ContactSelect
        value="ct-child-only"
        onChange={() => {}}
        currentLabel="Pat Child — Office manager"
        placeholder="Select contact"
      />,
    )

    const input = await screen.findByPlaceholderText('Select contact')
    await waitFor(() => expect(input).toHaveValue('Pat Child — Office manager'))
  })

  it('shows Unknown contact rather than the slug when no label is available', async () => {
    renderSelect(
      <ContactSelect value="ct-missing" onChange={() => {}} placeholder="Select contact" />,
    )

    const input = await screen.findByPlaceholderText('Select contact')
    await waitFor(() => expect(input).toHaveValue('Unknown contact'))
  })

  it('marks a deactivated current contact from the loaded list', async () => {
    contactsState = [
      ...existingContacts,
      {
        ...existingContacts[0]!,
        id: 3,
        slug: 'ct-retired',
        deactivatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]
    renderSelect(
      <ContactSelect value="ct-retired" onChange={() => {}} placeholder="Select contact" />,
    )

    const input = await screen.findByPlaceholderText('Select contact')
    await waitFor(() => expect(input).toHaveValue('Alice Owner — Owner (deactivated)'))
  })
})

describe('ContactSelect with an owner source', () => {
  const childList = (canCreateInline: boolean): AssignableMasterDataResponse => ({
    ownerOrgSlug: 'child',
    ownerName: 'Child Practice',
    vendors: [],
    contacts: [{ slug: 'ct-child', displayName: 'Pat Child', title: 'Office manager' }],
    canCreateInline,
  })

  function useOwnerList(path: string, body: AssignableMasterDataResponse | null) {
    const seen = { directory: 0, picker: [] as string[] }
    server.use(
      http.get(`${testApiBase}/api/contacts`, () => {
        seen.directory += 1
        return HttpResponse.json(contactsState)
      }),
      http.get(`${testApiBase}${path}`, ({ request }) => {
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
    const seen = useOwnerList('/api/org-profile/assignable-contacts', childList(false))
    renderSelect(
      <ContactSelect
        value="ct-retired"
        onChange={() => {}}
        currentLabel="Rita Retired (deactivated)"
        source={{ kind: 'profile', ownerPracticeSlug: 'child' }}
        placeholder="Select contact"
      />,
    )

    const input = await screen.findByPlaceholderText('Select contact')
    await waitFor(() => expect(input).toHaveValue('Rita Retired (deactivated)'))
    await user.click(input)
    expect(await screen.findByText('Pat Child — Office manager')).toBeInTheDocument()
    expect(screen.queryByText('Alice Owner — Owner')).not.toBeInTheDocument()
    expect(seen.picker).toEqual(['?ownerPracticeSlug=child'])
    expect(seen.directory).toBe(0)
  })

  it('QVR-178-WEB-02 hides inline create and names the owner when the caller cannot add there', async () => {
    const user = userEvent.setup()
    useOwnerList('/api/ops-scope/assignable-master-data', childList(false))
    renderSelect(
      <ContactSelect
        value=""
        onChange={() => {}}
        source={{ kind: 'record', ownerPracticeSlug: 'child' }}
        placeholder="Select contact"
      />,
    )
    await user.click(await screen.findByPlaceholderText('Select contact'))
    expect(
      await screen.findByText(/Contacts for Child Practice are added at the practice/),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add new contact/i })).not.toBeInTheDocument()
  })

  it('QVR-178-WEB-06 shows an error and keeps the current label when the picker route is missing', async () => {
    const seen = useOwnerList('/api/ops-scope/assignable-master-data', null)
    renderSelect(
      <ContactSelect
        value="ct-child"
        onChange={() => {}}
        currentLabel="Pat Child — Office manager"
        source={{ kind: 'record', ownerPracticeSlug: 'child' }}
        placeholder="Select contact"
      />,
    )
    expect(await screen.findByRole('status')).toHaveTextContent(/Couldn.t load contacts/)
    expect(screen.getByPlaceholderText('Select contact')).toHaveValue('Pat Child — Office manager')
    expect(seen.directory).toBe(0)
  })
})
