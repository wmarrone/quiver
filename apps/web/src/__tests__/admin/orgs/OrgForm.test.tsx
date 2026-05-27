import { OrgForm } from '@/components/admin/orgs/OrgForm'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

let posted: unknown = null
let patched: unknown = null

const platformOrg = {
  id: 1,
  slug: 'platformseed',
  name: 'Platform',
  type: ORG_TYPE_BY_KEY.get('platform')!.code,
  isHipaaCe: false,
  ehrSystem: null,
  ehrPracticeId: null,
  isPracticeGroup: false,
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

const server = setupServer(
  http.post(`${testApiBase}/api/orgs`, async ({ request }) => {
    posted = await request.json()
    return HttpResponse.json(
      {
        id: 9,
        slug: 'createdslug',
        name: (posted as { name: string }).name,
        type: (posted as { type: number }).type,
        isHipaaCe: false,
        ehrSystem: null,
        ehrPracticeId: null,
        deactivatedAt: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
      { status: 201 },
    )
  }),
  http.patch(`${testApiBase}/api/orgs/platformseed`, async ({ request }) => {
    patched = await request.json()
    const body = patched as { name?: string; type?: number }
    return HttpResponse.json({
      ...platformOrg,
      name: body.name ?? platformOrg.name,
      type: platformOrg.type,
      updatedAt: '2025-01-02T00:00:00.000Z',
    })
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  posted = null
  patched = null
})
afterAll(() => server.close())

describe('OrgForm', () => {
  it('shows validation for empty name', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OrgForm mode="create" onSuccess={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => {
      expect(screen.getByText(/name is required/i)).toBeInTheDocument()
    })
  })

  it('submit calls orgs.create with body', async () => {
    const user = userEvent.setup()
    const onSuccess = vi.fn()
    renderWithProviders(<OrgForm mode="create" onSuccess={onSuccess} />)
    await user.type(screen.getByRole('textbox', { name: /^name$/i }), 'Gamma Practice')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(posted).toMatchObject({
      name: 'Gamma Practice',
      type: expect.any(Number) as number,
      isHipaaCe: true,
    })
  })

  it('create form: audiology default locks HIPAA CE with helper text', () => {
    renderWithProviders(<OrgForm mode="create" onSuccess={vi.fn()} />)
    expect(screen.getByRole('checkbox', { name: /HIPAA covered entity/i })).toBeDisabled()
    expect(
      screen.getByText(/ENT\/Audiology practices are always HIPAA covered entities/i),
    ).toBeInTheDocument()
  })

  it('edit platform org omits type from PATCH and shows type as text', async () => {
    const user = userEvent.setup()
    const onSuccess = vi.fn()
    renderWithProviders(
      <OrgForm mode="edit" org={platformOrg} onSuccess={onSuccess} onCancel={vi.fn()} />,
    )
    expect(screen.getByText('Platform')).toBeInTheDocument()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    await user.clear(screen.getByRole('textbox', { name: /^name$/i }))
    await user.type(screen.getByRole('textbox', { name: /^name$/i }), 'Quiver Platform')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(patched).toMatchObject({
      name: 'Quiver Platform',
      slug: platformOrg.slug,
      isHipaaCe: false,
    })
    expect(patched as object).not.toHaveProperty('type')
    expect(patched as object).not.toHaveProperty('ehrSystem')
    expect(patched as object).not.toHaveProperty('ehrPracticeId')
  })
})
