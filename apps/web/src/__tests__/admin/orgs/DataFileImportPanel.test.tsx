import { DataFileImportPanel } from '@/components/admin/orgs/DataFileImportPanel'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import userEvent from '@testing-library/user-event'
import { screen, waitFor } from '@testing-library/react'
import type { OrgResponse } from '@quiver/types'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'

const org: OrgResponse = {
  id: 2,
  slug: 'acme',
  name: 'Acme Audiology',
  type: 2,
  isHipaaCe: true,
  ehrSystem: 1,
  ehrPracticeId: 'practice-1',
  isPracticeGroup: false,
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

const server = setupServer(
  http.get(`${testApiBase}/api/orgs/acme/ehr-connection/runs`, () =>
    HttpResponse.json({ items: [] }),
  ),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('DataFileImportPanel UI-report break-glass', () => {
  it('keeps NOAH visible and hides Line Items / Payments until the break-glass panel opens', async () => {
    renderWithProviders(<DataFileImportPanel org={org} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /import noah kb export/i })).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: /break-glass ui-report csvs/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /import billing csv/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /import payments csv/i })).not.toBeInTheDocument()
    expect(screen.getByText(/billing facts come from the nightly feed/i)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /break-glass ui-report csvs/i }))

    expect(await screen.findByRole('button', { name: /import billing csv/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /import payments csv/i })).toBeInTheDocument()
    expect(screen.getByText(/cannot seed invoices, lines, or payments/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /import noah kb export/i })).toBeInTheDocument()
  })
})
