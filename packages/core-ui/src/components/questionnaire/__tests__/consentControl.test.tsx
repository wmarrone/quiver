import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ConsentControl } from '../ConsentFields.js'

const question = {
  id: 'npp',
  type: 'consent' as const,
  prompt: 'Notice',
  documentKey: 'npp',
  required: true,
  sectionId: 'main',
  order: 0,
}

describe('ConsentControl', () => {
  it('shows the title, the full text, and an agree control whose name includes the title', async () => {
    const user = userEvent.setup()
    render(
      <ConsentControl
        question={question}
        value={undefined}
        onChange={vi.fn()}
        id="npp"
        presentation={{ title: 'Privacy notice', summary: 'Short', body: 'Full notice' }}
      />,
    )
    expect(screen.getByText('Privacy notice')).toBeInTheDocument()
    expect(screen.getByText('Short')).toBeInTheDocument()
    await user.click(screen.getByText('Read the full text'))
    expect(screen.getByText('Full notice')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /Privacy notice/ })).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /I decline/ })).not.toBeInTheDocument()
  })

  it('records decline when the optional decline choice is selected', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <ConsentControl
        question={{ ...question, required: false }}
        value={undefined}
        onChange={onChange}
        id="npp"
        presentation={{ title: 'Privacy notice', summary: 'Short', body: 'Full notice' }}
      />,
    )
    expect(screen.getByRole('radio', { name: /I agree/ })).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: /I decline/ }))
    expect(onChange).toHaveBeenCalledWith('decline')
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })
})
