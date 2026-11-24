import { NoahPatientDetail } from '@/components/clinicalReview/NoahPatientDetail'
import { NoahPatientList } from '@/components/clinicalReview/NoahPatientList'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { NoahPatientRecordField } from '@quiver/types'
import { describe, expect, it, vi } from 'vitest'

const readableHook = vi.hoisted(() =>
  vi.fn((..._args: unknown[]) => ({
    data: undefined,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  })),
)

const listState = vi.hoisted(() => ({
  data: undefined as
    | {
        items: Array<{
          slug: string
          givenName: string | null
          familyName: string | null
          displayFullName: string | null
          dateOfBirth: string | null
          ehrId: string | null
          ehrUpdatedAt: string | null
          deactivatedAt: string | null
        }>
        page: number
        pageSize: number
        total: number
      }
    | undefined,
  isLoading: false,
  isFetching: false,
  isError: false,
  refetch: vi.fn(),
}))

const detailState = vi.hoisted(() => ({
  data: undefined as
    | {
        patient: {
          slug: string
          givenName: string | null
          familyName: string | null
          displayFullName: string | null
          dateOfBirth: string | null
          email: string | null
          phone: string | null
          addressLine1: string | null
          addressLine2: string | null
          city: string | null
          state: string | null
          country: string | null
          postalCode: string | null
          deactivatedAt: string | null
        }
        record: NoahPatientRecordField[]
        sessions: Array<{
          sessionId: string | null
          actions: Array<{
            captureSlug: string
            dataType: number | null
            label: string
            actionDate: string | null
            sessionId: string | null
            presentation: 'public' | 'stub'
            stubReason?: 'unparsed'
            outline?: Array<{ label: string; encrypted?: boolean; expandable?: boolean }>
            omittedField?: boolean
            parseRejections?: Array<{
              status: 'parse_rejected'
              reason: string
              byteSize: number
            }>
            publicDocument?: unknown
          }>
        }>
      }
    | undefined,
  isLoading: false,
  isFetching: false,
  isError: false,
  refetch: vi.fn(),
}))

vi.mock('@/hooks/useNoahClinicalReview', () => ({
  useNoahPatients: () => listState,
  useNoahPatient: () => detailState,
  useNoahActionTree: () => ({
    data: undefined,
    isLoading: false,
    isError: false,
    isFetching: false,
  }),
  useNoahActionReadable: (...args: unknown[]) => readableHook(...args),
}))

describe('Noah patient list', () => {
  it('shows the empty harvest message', () => {
    listState.isLoading = false
    listState.isError = false
    listState.data = { items: [], page: 1, pageSize: 25, total: 0 }
    render(
      <MemoryRouter>
        <NoahPatientList />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Noah' })).toBeInTheDocument()
    expect(screen.getByText('No Noah patients yet')).toBeInTheDocument()
    expect(
      screen.getByText(
        'Noah patients appear after Harvest or a delivered change. Refresh grant does not add a patient.',
      ),
    ).toBeInTheDocument()
  })

  it('shows a loading skeleton before the empty message', () => {
    listState.isLoading = true
    listState.isError = false
    listState.data = undefined
    const view = render(
      <MemoryRouter>
        <NoahPatientList />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Noah' })).toBeInTheDocument()
    expect(screen.queryByText('No Noah patients yet')).not.toBeInTheDocument()
    expect(view.container.querySelector('[data-slot="skeleton"]')).not.toBeNull()
  })

  it('shows an error with retry', () => {
    listState.isLoading = false
    listState.isError = true
    listState.data = undefined
    render(
      <MemoryRouter>
        <NoahPatientList />
      </MemoryRouter>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to load Noah patients.')
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('links a patient into the admin shell', () => {
    listState.isLoading = false
    listState.isError = false
    listState.data = {
      items: [
        {
          slug: 'pat-1',
          givenName: 'Ada',
          familyName: 'Lovelace',
          displayFullName: 'Ada Lovelace',
          dateOfBirth: '1980-01-02',
          ehrId: null,
          ehrUpdatedAt: null,
          deactivatedAt: null,
        },
      ],
      page: 1,
      pageSize: 25,
      total: 1,
    }
    render(
      <MemoryRouter>
        <NoahPatientList basePath="/admin/orgs/hub/clinical-review" />
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: 'Ada Lovelace' })).toHaveAttribute(
      'href',
      '/admin/orgs/hub/clinical-review/noah/pat-1',
    )
  })
})

describe('Noah patient detail', () => {
  it('shows a loading skeleton', () => {
    detailState.isLoading = true
    detailState.isError = false
    detailState.data = undefined
    const view = render(
      <MemoryRouter>
        <NoahPatientDetail patientSlug="pat-1" />
      </MemoryRouter>,
    )
    expect(screen.queryByText('Demographics')).not.toBeInTheDocument()
    expect(view.container.querySelector('[data-slot="skeleton"]')).not.toBeNull()
  })

  it('shows an error with retry', () => {
    detailState.isLoading = false
    detailState.isError = true
    detailState.data = undefined
    render(
      <MemoryRouter>
        <NoahPatientDetail patientSlug="pat-1" />
      </MemoryRouter>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to load this Noah patient.')
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('shows the Encrypted marker for a private slot and links to the clinical chart', () => {
    detailState.isLoading = false
    detailState.isError = false
    detailState.data = {
      patient: {
        slug: 'pat-1',
        givenName: 'Ada',
        familyName: 'Lovelace',
        displayFullName: 'Ada Lovelace',
        dateOfBirth: '1980-01-02',
        email: 'ada@example.com',
        phone: null,
        addressLine1: null,
        addressLine2: null,
        city: null,
        state: null,
        country: null,
        postalCode: null,
        deactivatedAt: null,
      },
      record: [],
      sessions: [
        {
          sessionId: null,
          actions: [
            {
              captureSlug: 'cap-1',
              dataType: 131,
              label: 'Fitting',
              actionDate: '2024-01-02T00:00:00.000Z',
              sessionId: null,
              presentation: 'public',
              outline: [{ label: 'Encrypted', encrypted: true, expandable: false }],
            },
          ],
        },
      ],
    }
    render(
      <MemoryRouter>
        <NoahPatientDetail patientSlug="pat-1" />
      </MemoryRouter>,
    )
    expect(screen.queryByText('Encrypted')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Record structure' }))
    expect(screen.getByText('Encrypted')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open clinical chart' })).toHaveAttribute(
      'href',
      '/clinical-review/pat-1',
    )
  })

  it('shows the Noah patient record in place of the demographics card', () => {
    detailState.isLoading = false
    detailState.isError = false
    detailState.data = {
      patient: {
        slug: 'pat-1',
        givenName: 'Testgiven',
        familyName: 'Testfamily',
        displayFullName: null,
        dateOfBirth: null,
        email: null,
        phone: null,
        addressLine1: null,
        addressLine2: null,
        city: null,
        state: null,
        country: null,
        postalCode: null,
        deactivatedAt: null,
      },
      record: [
        { field: 'MiddleName', label: 'Middle name', value: { kind: 'text', text: 'Testmiddle' } },
      ],
      sessions: [],
    }
    render(
      <MemoryRouter>
        <NoahPatientDetail patientSlug="pat-1" />
      </MemoryRouter>,
    )
    expect(screen.getByText('Noah patient record')).toBeInTheDocument()
    expect(screen.queryByText('Demographics')).not.toBeInTheDocument()
    expect(screen.getByText('Middle name')).toBeInTheDocument()
    expect(screen.getByText('Testmiddle')).toBeInTheDocument()
  })

  it('shows a parse rejection beside the omitted-field sentence', () => {
    detailState.isLoading = false
    detailState.isError = false
    detailState.data = {
      patient: {
        slug: 'pat-1',
        givenName: 'Ada',
        familyName: 'Lovelace',
        displayFullName: 'Ada Lovelace',
        dateOfBirth: null,
        email: null,
        phone: null,
        addressLine1: null,
        addressLine2: null,
        city: null,
        state: null,
        country: null,
        postalCode: null,
        deactivatedAt: null,
      },
      record: [],
      sessions: [
        {
          sessionId: null,
          actions: [
            {
              captureSlug: 'cap-1',
              dataType: 1,
              label: 'Audiogram',
              actionDate: null,
              sessionId: null,
              presentation: 'stub',
              stubReason: 'unparsed',
              omittedField: true,
              parseRejections: [
                { status: 'parse_rejected', reason: 'base64_over_cap', byteSize: 12 },
              ],
            },
          ],
        },
      ],
    }
    render(
      <MemoryRouter>
        <NoahPatientDetail patientSlug="pat-1" />
      </MemoryRouter>,
    )
    expect(screen.getByText('A stored field was too large to keep.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Record structure' }))
    expect(screen.getByText('Parse rejected: base64_over_cap (12 bytes).')).toBeInTheDocument()
  })
})
