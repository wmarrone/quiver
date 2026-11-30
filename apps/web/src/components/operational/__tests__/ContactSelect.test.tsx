import { testApiBase } from '@/__tests__/test-utils'
import { ContactSelect } from '@/components/operational/ContactSelect'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type { ContactResponse } from '@quiver/types'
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
