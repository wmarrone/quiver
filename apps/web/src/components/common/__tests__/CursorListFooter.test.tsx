import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CursorListFooter } from '../CursorListFooter'

describe('CursorListFooter', () => {
  it('announces shown count and offers Load more when hasMore', async () => {
    const user = userEvent.setup()
    const onLoadMore = vi.fn()
    render(<CursorListFooter shownCount={50} hasMore onLoadMore={onLoadMore} noun="patients" />)

    expect(screen.getByText('Showing 50 patients (more available)')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Load more' }))
    expect(onLoadMore).toHaveBeenCalledOnce()
  })

  it('hides Load more when there is no next page', () => {
    render(<CursorListFooter shownCount={12} hasMore={false} onLoadMore={() => {}} />)
    expect(screen.getByText('Showing 12 results')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
  })

  it('renders nothing when shownCount is 0', () => {
    const { container } = render(<CursorListFooter shownCount={0} hasMore onLoadMore={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })
})
