import { OrgCreateWizard } from '@/components/admin/orgs/OrgCreateWizard'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

let posted: unknown = null

const server = setupServer(
  http.get(`${testApiBase}/api/orgs`, () =>
    HttpResponse.json([
      {
        id: 2,
        slug: 'beta',
        name: 'Beta Network',
        type: ORG_TYPE_BY_KEY.get('network')!.code,
        isHipaaCe: false,
        ehrSystem: null,
        ehrPracticeId: null,
        isPracticeGroup: false,
        deactivatedAt: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
        userCount: 0,
        locationCount: 0,
      },
      {
        id: 3,
        slug: 'hillside',
        name: 'Hillside Audiology',
        type: ORG_TYPE_BY_KEY.get('aud_practice')!.code,
        isHipaaCe: true,
        ehrSystem: null,
        ehrPracticeId: null,
        isPracticeGroup: false,
        deactivatedAt: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
        userCount: 0,
        locationCount: 0,
      },
    ]),
  ),
  http.post(`${testApiBase}/api/orgs/from-scenario`, async ({ request }) => {
    posted = await request.json()
    const body = posted as { org: { name: string; type: number } }
    return HttpResponse.json(
      {
        org: {
          id: 9,
          slug: 'createdslug',
          name: body.org.name,
          type: body.org.type,
          isHipaaCe: true,
          ehrSystem: null,
          ehrPracticeId: null,
          isPracticeGroup: false,
          deactivatedAt: null,
          createdAt: '2025-01-01T00:00:00.000Z',
          updatedAt: '2025-01-01T00:00:00.000Z',
        },
        relatedOrgs: [],
      },
      { status: 201 },
    )
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  posted = null
})
afterAll(() => server.close())

describe('OrgCreateWizard', () => {
  it('shows sectioned scenarios and lists operating units and location tags as options for region/brand', async () => {
    renderWithProviders(<OrgCreateWizard onSuccess={vi.fn()} />)
    expect(screen.getByText('Practices')).toBeInTheDocument()
    expect(screen.getByText('Ownership network')).toBeInTheDocument()
    expect(screen.getByText('Financial visibility only')).toBeInTheDocument()
    expect(screen.getByText('Support services')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /ownership network \(parent\)/i }),
    ).toBeInTheDocument()
    expect(screen.queryByText(/regional tier, brand rollup/i)).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /ownership network \(parent\)/i }))
    expect(screen.getByText(/operating units/i)).toBeInTheDocument()
    expect(screen.getByText(/location tags/i)).toBeInTheDocument()
    expect(screen.queryByText(/create operating units/i)).toBeNull()
  })

  it('shows practice-group HIPAA as read-only and keeps slug generated until asked', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgCreateWizard onSuccess={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /multiple ehr instances/i }))
    expect(screen.getByRole('button', { name: 'Change scenario' })).toBeInTheDocument()
    expect(screen.getByText('Use when')).toBeInTheDocument()
    expect(screen.getByText(/don.t use when/i)).toBeInTheDocument()
    expect(
      screen.queryByRole('checkbox', { name: /hipaa covered entity/i }),
    ).not.toBeInTheDocument()
    expect(screen.getByText('HIPAA covered entity')).toBeInTheDocument()
    expect(screen.queryByText('Yes')).not.toBeInTheDocument()
    expect(
      screen.getByText(/one legal practice, so it is a hipaa covered entity/i),
    ).toBeInTheDocument()
    expect(screen.queryByText(/create operating units/i)).toBeNull()
    expect(screen.getByText(/A unit cannot span two EHRs/)).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /^slug$/i })).not.toBeInTheDocument()
    expect(screen.getByText(/generated automatically/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Set slug' }))
    expect(screen.getByRole('textbox', { name: /^slug$/i })).toBeInTheDocument()
    expect(screen.getByText('0 / 24')).toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: /^slug$/i }), 'acme')
    expect(screen.getByText('4 / 24')).toBeInTheDocument()
  })

  it('defaults Single EHR instance type to Audiology radios', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgCreateWizard onSuccess={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /single ehr instance/i }))
    const aud = screen.getByRole('radio', { name: 'Audiology' })
    const ent = screen.getByRole('radio', { name: 'ENT' })
    expect(aud).toBeChecked()
    expect(ent).not.toBeChecked()
    await user.click(ent)
    expect(ent).toBeChecked()
    expect(aud).not.toBeChecked()
  })

  it('hides HIPAA covered entity for an ownership network', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgCreateWizard onSuccess={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /ownership network \(parent\)/i }))
    expect(screen.queryByText('HIPAA covered entity')).not.toBeInTheDocument()
  })

  it('shows access families for a practice group with clinical on', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgCreateWizard onSuccess={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /multiple ehr instances/i }))
    await user.type(screen.getByLabelText(/^name$/i), 'Acme Group')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByText(/what data will this org/i)).toBeInTheDocument()
    expect(screen.getByLabelText('Clinical')).toBeChecked()
  })

  it('does not offer an owning network on Single EHR instance', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgCreateWizard onSuccess={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /single ehr instance/i }))
    await user.type(screen.getByLabelText(/^name$/i), 'Hillside')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByText(/what data will this org/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.queryByText(/owning network/i)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create organization' })).toBeInTheDocument()
  })

  it('does not offer a Parent block on practice group connections', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgCreateWizard onSuccess={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /multiple ehr instances/i }))
    await user.type(screen.getByLabelText(/^name$/i), 'Acme Group')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByRole('heading', { name: 'Member practices' })).toBeInTheDocument()
    expect(screen.queryByText(/parent ownership network/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/^parent$/i)).not.toBeInTheDocument()
  })

  it('lets a practice group pick an existing member practice', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgCreateWizard onSuccess={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /multiple ehr instances/i }))
    await user.type(screen.getByLabelText(/^name$/i), 'Acme Group')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getAllByRole('button', { name: 'Pick existing' })[0]!)
    expect(screen.getByRole('combobox')).toBeInTheDocument()
    await user.click(screen.getByRole('combobox'))
    expect(screen.getByRole('option', { name: /hillside audiology/i })).toBeInTheDocument()
  })

  it('skips access families for Investor', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgCreateWizard onSuccess={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /investor \/ pe fund/i }))
    await user.type(screen.getByLabelText(/^name$/i), 'Acme Capital')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.queryByText(/what data will this org/i)).not.toBeInTheDocument()
    expect(screen.getByText(/how does it connect/i)).toBeInTheDocument()
  })

  it('requires HIPAA BA when Advanced Support Service clinical is on', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgCreateWizard onSuccess={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Advanced' }))
    await user.click(screen.getAllByRole('combobox')[0]!)
    await user.click(screen.getByRole('option', { name: 'Support Service' }))
    await user.type(screen.getByLabelText(/^name$/i), 'RCM Advanced')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByText(/what data will this org/i)).toBeInTheDocument()
    expect(screen.getByLabelText('HIPAA business associate')).toBeInTheDocument()
    expect(screen.getByLabelText('Clinical')).not.toBeChecked()
    await user.click(screen.getByLabelText('Clinical'))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByText(/hipaa ba is required/i)).toBeInTheDocument()
  })

  it('starts ownership Network clinical on (D1 type template)', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgCreateWizard onSuccess={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /ownership network \(parent\)/i }))
    await user.type(screen.getByLabelText(/^name$/i), 'Acme Holdings')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByLabelText('Clinical')).toBeChecked()
    expect(screen.getByLabelText('Financial')).toBeChecked()
    expect(screen.getByLabelText('Operational')).toBeChecked()
  })

  it('requires HIPAA BA when Support Service clinical is on', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgCreateWizard onSuccess={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /partner \/ vendor support/i }))
    await user.type(screen.getByLabelText(/^name$/i), 'RCM Partner')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByText(/what data will this org/i)).toBeInTheDocument()
    await user.click(screen.getByLabelText('Clinical'))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByText(/hipaa ba is required/i)).toBeInTheDocument()
  })

  it('parent launch hides Advanced, attaches parentOrgSlug, and offers add another', async () => {
    const user = userEvent.setup()
    const onSuccess = vi.fn()
    const parent = {
      id: 2,
      slug: 'beta',
      name: 'Beta Network',
      type: ORG_TYPE_BY_KEY.get('network')!.code,
      isHipaaCe: false,
      ehrSystem: null,
      ehrPracticeId: null,
      isPracticeGroup: false,
      deactivatedAt: null,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    }
    renderWithProviders(
      <OrgCreateWizard
        onSuccess={onSuccess}
        launch={{ source: 'parent', parent, initialScenarioId: 'owned_clinic' }}
      />,
    )
    expect(screen.queryByRole('button', { name: 'Advanced' })).not.toBeInTheDocument()
    expect(screen.getByText(/attached under Beta Network/i)).toBeInTheDocument()
    await user.type(screen.getByLabelText(/^name$/i), 'Child Clinic')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByRole('button', { name: 'Create' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create and add another' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalled()
    })
    expect(posted).toMatchObject({
      scenarioId: 'owned_clinic',
      parentOrgSlug: 'beta',
      org: { name: 'Child Clinic' },
    })
  })

  it('drops stale related rows when Advanced type changes', async () => {
    const user = userEvent.setup()
    const onSuccess = vi.fn()
    renderWithProviders(<OrgCreateWizard onSuccess={onSuccess} />)
    await user.click(screen.getByRole('button', { name: 'Advanced' }))
    await user.click(screen.getAllByRole('combobox')[0]!)
    await user.click(screen.getByRole('option', { name: 'Network' }))
    await user.type(screen.getByLabelText(/^name$/i), 'Manual Network')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getAllByRole('button', { name: 'Pick existing' })[0]!)
    await user.click(screen.getByRole('combobox'))
    await user.click(screen.getByRole('option', { name: /hillside audiology/i }))
    await user.click(screen.getByRole('button', { name: 'Back' }))
    await user.click(screen.getByRole('button', { name: 'Back' }))
    await user.click(screen.getAllByRole('combobox')[0]!)
    await user.click(screen.getByRole('option', { name: 'Investor' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.queryByText(/hillside audiology/i)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByText(/no related organizations/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create organization' }))
    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalled()
    })
    expect(posted).toMatchObject({
      scenarioId: 'advanced',
      org: { name: 'Manual Network' },
    })
    expect((posted as { related?: unknown[] }).related ?? []).toEqual([])
  })

  it('shows a Review-step error when Support Service clinical has no client', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgCreateWizard onSuccess={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /partner \/ vendor support/i }))
    await user.type(screen.getByLabelText(/^name$/i), 'RCM Partner')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getByLabelText('Clinical'))
    await user.click(screen.getByLabelText('HIPAA business associate'))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByRole('button', { name: 'Create organization' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create organization' }))
    expect(screen.getByText(/at least one client organization/i)).toBeInTheDocument()
    expect(posted).toBeNull()
  })

  it('exposes a practice-group toggle for Advanced Network', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgCreateWizard onSuccess={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Advanced' }))
    await user.click(screen.getAllByRole('combobox')[0]!)
    await user.click(screen.getByRole('option', { name: 'Network' }))
    expect(screen.getByLabelText('Practice group')).toBeInTheDocument()
  })

  it('rejects an EHR practice id without a system', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgCreateWizard onSuccess={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /single ehr instance/i }))
    await user.type(screen.getByLabelText(/^name$/i), 'Hillside')
    await user.type(screen.getByLabelText(/ehr practice id/i), 'clinic-1')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByText(/select an ehr system/i)).toBeInTheDocument()
  })

  it('validates a related create draft before leaving Connections', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgCreateWizard onSuccess={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /multiple ehr instances/i }))
    await user.type(screen.getByLabelText(/^name$/i), 'Acme Group')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getAllByRole('button', { name: 'Create new' })[0]!)
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByText(/name is required/i)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Member practices' })).toBeInTheDocument()
  })

  it('pick-existing option and confirm show org name, not slug', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgCreateWizard onSuccess={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Advanced' }))
    await user.click(screen.getAllByRole('combobox')[0]!)
    await user.click(screen.getByRole('option', { name: 'Network' }))
    await user.type(screen.getByLabelText(/^name$/i), 'Manual Network')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getAllByRole('button', { name: 'Pick existing' })[0]!)
    await user.click(screen.getByRole('combobox'))
    const hillsideOption = screen.getByRole('option', { name: 'Hillside Audiology' })
    expect(hillsideOption).toBeInTheDocument()
    expect(hillsideOption).not.toHaveTextContent('hillside')
    await user.click(hillsideOption)
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByText('Manual Network')).toBeInTheDocument()
    expect(screen.queryByText(/· hillside/i)).not.toBeInTheDocument()
    expect(screen.getByText(/hillside audiology \(existing\)/i)).toBeInTheDocument()
    expect(screen.queryByText(/hillside audiology.*hillside/i)).not.toBeInTheDocument()
  })

  it('Advanced still reaches the create review', async () => {
    const user = userEvent.setup()
    const onSuccess = vi.fn()
    renderWithProviders(<OrgCreateWizard onSuccess={onSuccess} />)
    await user.click(screen.getByRole('button', { name: 'Advanced' }))
    await user.type(screen.getByLabelText(/^name$/i), 'Manual Org')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByText(/what data will this org/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByRole('button', { name: 'Create organization' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create organization' }))
    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalled()
    })
    expect(posted).toMatchObject({
      scenarioId: 'advanced',
      org: { name: 'Manual Org' },
    })
  })
})
