import { testApiBase } from '@/__tests__/test-utils'
import {
  AssigneeSelect,
  encodeEhrAssignee,
  parseAssigneeSelection,
} from '@/components/operational/AssigneeSelect'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type { CdrEhrUserResponse, UserResponse } from '@quiver/types'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { useState, type ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const quiverUsers: UserResponse[] = [
  {
    id: 1,
    slug: 'u-alice',
    email: 'alice@clinic.example',
    firstName: 'Alice',
    lastName: 'Admin',
    orgId: 10,
    isAdmin: true,
    isProvider: false,
    cognitoSub: null,
    provisioningStatus: 'active',
    ehrUserSlug: null,
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    locationIds: [],
    nonclinicalScope: 'none',
    operatingUnitSlugs: [],
  },
]

const ehrUsers: CdrEhrUserResponse[] = [
  {
    id: 20,
    slug: 'ehr-bob',
    givenName: 'Bob',
    familyName: 'Staff',
    fullName: 'Bob Staff',
    email: 'bob@clinic.example',
    title: null,
    roleCode: 'staff',
    isProvider: false,
    isProviderOverridden: false,
    deactivatedAt: null,
    ehrUpdatedAt: null,
  },
]

const server = setupServer(
  http.get(`${testApiBase}/api/users`, () => HttpResponse.json(quiverUsers)),
  http.get(`${testApiBase}/api/cdr/ehr-users`, () => HttpResponse.json(ehrUsers)),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function Harness({ onChange }: { onChange?: (v: string) => void }) {
  const [value, setValue] = useState('')
  return (
    <AssigneeSelect
      value={value}
      onChange={(v) => {
        setValue(v)
        onChange?.(v)
      }}
      placeholder="Select assignee"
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

describe('parseAssigneeSelection', () => {
  it('parses user, ehr, and empty encodings', () => {
    expect(parseAssigneeSelection('')).toEqual({ kind: 'none', slug: '' })
    expect(parseAssigneeSelection('u-alice')).toEqual({ kind: 'user', slug: 'u-alice' })
    expect(parseAssigneeSelection(encodeEhrAssignee('ehr-bob'))).toEqual({
      kind: 'ehr',
      slug: 'ehr-bob',
    })
  })
})

describe('AssigneeSelect', () => {
  it('selects a platform user by slug', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    renderSelect(<Harness onChange={onChange} />)

    const input = await screen.findByPlaceholderText('Select assignee')
    await user.click(input)
    expect(await screen.findByText('Alice Admin')).toBeInTheDocument()
    await user.click(screen.getByText('Alice Admin'))
    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith('u-alice')
    })
    await waitFor(() => {
      expect(input).toHaveValue('Alice Admin')
    })
  })

  it('encodes an EHR-only selection for later provisioning', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    renderSelect(<Harness onChange={onChange} />)

    const input = await screen.findByPlaceholderText('Select assignee')
    await user.click(input)
    expect(await screen.findByText('Bob Staff')).toBeInTheDocument()
    await user.click(screen.getByText('Bob Staff'))
    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith(encodeEhrAssignee('ehr-bob'))
    })
    await waitFor(() => {
      expect(input).toHaveValue('Bob Staff')
    })
  })

  it('shows a preselected assignee label in the closed input', async () => {
    renderSelect(
      <AssigneeSelect value="u-alice" onChange={() => {}} placeholder="Select assignee" />,
    )
    const input = await screen.findByPlaceholderText('Select assignee')
    await waitFor(() => {
      expect(input).toHaveValue('Alice Admin')
    })
  })

  it('keeps the selected label visible after choosing inside a Dialog', async () => {
    const user = userEvent.setup()

    function DialogHarness() {
      const [value, setValue] = useState('')
      return (
        <Dialog open>
          <DialogContent aria-describedby={undefined}>
            <DialogHeader>
              <DialogTitle>Edit equipment</DialogTitle>
            </DialogHeader>
            <AssigneeSelect value={value} onChange={setValue} placeholder="Select assignee" />
          </DialogContent>
        </Dialog>
      )
    }

    renderSelect(<DialogHarness />)

    const input = await screen.findByPlaceholderText('Select assignee')
    await user.click(input)
    await user.click(await screen.findByText('Alice Admin'))
    await waitFor(() => {
      expect(input).toHaveValue('Alice Admin')
    })
  })
})
