import {
  keepPreviousPageIfFiltersMatch,
  useCdrCardListPaging,
  useCdrListPaging,
  useClampCdrPageToTotal,
  useResetCdrPageWhenFiltersChange,
} from '@/hooks/useCdrListPaging'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'

function Probe() {
  const { paging, setPaging } = useCdrListPaging({ sort: 'familyName', order: 'ASC' })
  const [q, setQ] = useState('')
  useResetCdrPageWhenFiltersChange(setPaging, { q })

  return (
    <div>
      <p>page={paging.page}</p>
      <button type="button" onClick={() => setPaging({ page: paging.page + 1 })}>
        next
      </button>
      <button type="button" onClick={() => setQ('ab')}>
        filter
      </button>
    </div>
  )
}

function HistoryProbe() {
  const { paging, setPaging } = useCdrListPaging({ sort: 'familyName', order: 'ASC' })
  const navigate = useNavigate()
  return (
    <div>
      <p>page={paging.page}</p>
      <button type="button" onClick={() => setPaging({ page: paging.page + 1 })}>
        next
      </button>
      <button type="button" onClick={() => navigate(-1)}>
        back
      </button>
    </div>
  )
}

function CardPageProbe({ slug }: { slug: string }) {
  const { page, setPage } = useCdrCardListPaging(slug)
  return (
    <div>
      <p>page={page}</p>
      <button type="button" onClick={() => setPage(3)}>
        jump
      </button>
    </div>
  )
}

function ClampProbe({ total }: { total: number }) {
  const { paging, setPaging } = useCdrListPaging({ sort: 'familyName', order: 'ASC' })
  useClampCdrPageToTotal(paging, setPaging, total)
  return <p>page={paging.page}</p>
}

describe('useCdrListPaging', () => {
  it('stays on page 2 after next; only a real filter change resets to page 1', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <Probe />
      </MemoryRouter>,
    )

    expect(screen.getByText('page=1')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'next' }))
    expect(screen.getByText('page=2')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'filter' }))
    expect(screen.getByText('page=1')).toBeInTheDocument()
  })

  it('pushes page changes so Back returns to the previous page', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <HistoryProbe />
      </MemoryRouter>,
    )
    await user.click(screen.getByRole('button', { name: 'next' }))
    await user.click(screen.getByRole('button', { name: 'next' }))
    expect(screen.getByText('page=3')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'back' }))
    expect(screen.getByText('page=2')).toBeInTheDocument()
  })

  it('clamps a stale page to the last page when total shrinks', async () => {
    render(
      <MemoryRouter initialEntries={['/?page=99']}>
        <ClampProbe total={50} />
      </MemoryRouter>,
    )
    expect(await screen.findByText('page=2')).toBeInTheDocument()
  })

  it('resets card page to 1 when the patient slug changes', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<CardPageProbe slug="pata" />)
    await user.click(screen.getByRole('button', { name: 'jump' }))
    expect(screen.getByText('page=3')).toBeInTheDocument()
    rerender(<CardPageProbe slug="patb" />)
    expect(screen.getByText('page=1')).toBeInTheDocument()
  })
})

describe('keepPreviousPageIfFiltersMatch', () => {
  const keep = keepPreviousPageIfFiltersMatch<
    { items: string[] },
    { slug?: string; limit: number; page: number }
  >({ slug: 'patb', limit: 25, page: 1 }, ['slug', 'limit'])

  it('keeps rows across a page turn for the same patient', () => {
    const prev = keep(
      { items: ['visit-a'] },
      {
        queryKey: ['cdrPatientVisits', { slug: 'patb', limit: 25, page: 2 }],
      },
    )
    expect(prev).toEqual({ items: ['visit-a'] })
  })

  it('drops rows when the patient slug changes', () => {
    const prev = keep(
      { items: ['visit-a'] },
      {
        queryKey: ['cdrPatientVisits', { slug: 'pata', limit: 25, page: 1 }],
      },
    )
    expect(prev).toBeUndefined()
  })
})
