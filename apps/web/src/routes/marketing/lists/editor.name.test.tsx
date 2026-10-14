import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MARKETING_LIST_NAME_EDITOR_HINT } from '@quiver/types'
import MarketingSupportListEditorRoute from './editor'

const createMutate = vi.hoisted(() => vi.fn())
const downloadMembershipCsv = vi.hoisted(() => vi.fn())
const hooks = vi.hoisted(() => {
  const detail = {
    name: 'Hearing Aid Upgrades (2025+)',
    description: null,
    status: 'draft' as const,
    streamDedupe: false,
    criteria: { version: 1 as const, all: [] },
    columnKeys: ['patient.given_name'],
    webhookUrl: null,
    webhookMethod: null,
    webhookTemplate: null,
    webhookHeaderNames: [] as string[],
  }
  const idle = { isError: false, isLoading: false, refetch: () => undefined }
  const pending = { mutateAsync: async () => undefined, isPending: false }
  return { detail, idle, pending }
})

vi.mock('@/hooks/useMarketingSupportLists', () => ({
  useMarketingSupportList: (slug?: string) => ({
    ...hooks.idle,
    data: slug == null ? undefined : hooks.detail,
  }),
  useMarketingSupportListMemberships: () => ({
    ...hooks.idle,
    data: { items: [] },
  }),
  useMarketingSupportListRuns: () => ({
    ...hooks.idle,
    data: { items: [] },
  }),
  useCreateMarketingSupportList: () => ({ ...hooks.pending, mutateAsync: createMutate }),
  useUpdateMarketingSupportList: () => hooks.pending,
  usePreviewMarketingSupportList: () => ({
    ...hooks.pending,
    mutateAsync: async () => ({ count: 0, sample: [] }),
  }),
  useRunMarketingSupportList: () => hooks.pending,
  useActivateMarketingMembership: () => hooks.pending,
  useBulkActivateMarketingMemberships: () => hooks.pending,
  useSendMarketingWebhook: () => hooks.pending,
  useIssueMarketingDownload: () => hooks.pending,
  useMarketingDownloads: () => ({
    ...hooks.idle,
    data: { items: [] },
  }),
  useRevokeMarketingDownload: () => hooks.pending,
}))

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    marketingSupportLists: { downloadMembershipCsv },
  }),
}))

vi.mock('@/hooks/useOrgContext', () => ({
  useOrgContext: () => ({ xOrgContext: undefined }),
}))

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() },
}))

function renderEditor(slug: string) {
  return render(
    <MemoryRouter initialEntries={[`/marketing/lists/${slug}`]}>
      <Routes>
        <Route path="/marketing/lists/:slug" element={<MarketingSupportListEditorRoute />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('marketing list editor name', () => {
  beforeEach(() => {
    createMutate.mockReset()
    downloadMembershipCsv.mockReset()
    URL.createObjectURL = vi.fn(() => 'blob:list')
    URL.revokeObjectURL = vi.fn()
  })

  it('shows the recipient hint and no diagnosis warning', () => {
    renderEditor('new')
    expect(screen.getByText(MARKETING_LIST_NAME_EDITOR_HINT)).toHaveTextContent(
      'Invited recipients see this name in emails, on the download page and in the file name.',
    )
    expect(screen.queryByText(/diagnosis/i)).toBeNull()
    expect(screen.queryByText(/patient details/i)).toBeNull()
    expect(document.body.textContent).not.toMatch(/diagnosis/i)
    expect(document.body.textContent).not.toMatch(/patient details/i)
  })

  it('blocks save from another tab and does not invent Untitled list', async () => {
    const user = userEvent.setup()
    renderEditor('new')
    await user.click(screen.getByRole('tab', { name: 'Criteria' }))
    expect(screen.queryByLabelText('Name')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('name is required')
    expect(createMutate).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('Untitled list')
  })

  it('shows the same character message the schema uses', async () => {
    const user = userEvent.setup()
    renderEditor('new')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'North\u202EClinic' } })
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'name contains characters that are not allowed',
    )
    expect(createMutate).not.toHaveBeenCalled()
  })

  it('downloads with the server filename', async () => {
    const user = userEvent.setup()
    const filename = 'hearing-aid-upgrades-2025_2026-10-14.csv'
    downloadMembershipCsv.mockResolvedValue({ blob: new Blob(['col\n']), filename })
    const downloads: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function mockClick(
      this: HTMLAnchorElement,
    ) {
      downloads.push(this.download)
    })
    renderEditor('listslugaaaaaaaaaaaaaa')
    await user.click(screen.getByRole('tab', { name: 'Columns' }))
    await user.click(screen.getByRole('button', { name: 'Download membership CSV' }))
    await vi.waitFor(() => expect(downloads).toEqual([filename]))
    expect(downloads[0]).not.toBe('listslugaaaaaaaaaaaaaa.membership.csv')
  })
})
