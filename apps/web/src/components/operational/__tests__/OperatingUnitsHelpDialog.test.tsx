import { OperatingUnitsHelpDialog } from '@/components/operational/OperatingUnitsHelpDialog'
import { operatingUnitHelpVariant } from '@/components/operational/operatingUnitHelp'
import { ORG_TYPES } from '@quiver/types'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

const AUD = ORG_TYPES.find((t) => t.key === 'aud_practice')!.code
const NETWORK = ORG_TYPES.find((t) => t.key === 'network')!.code

function renderHelp(props: ComponentProps<typeof OperatingUnitsHelpDialog>) {
  return render(
    <MemoryRouter>
      <OperatingUnitsHelpDialog {...props} />
    </MemoryRouter>,
  )
}

describe('operatingUnitHelpVariant', () => {
  it('prefers practice-group over org type', () => {
    expect(operatingUnitHelpVariant({ isPracticeGroup: true, orgType: NETWORK })).toBe(
      'practiceGroup',
    )
  })

  it('treats a practice org as practice even with one portfolio practice', () => {
    expect(operatingUnitHelpVariant({ isPracticeGroup: false, orgType: AUD })).toBe('practice')
  })

  it('treats a regular Network as portfolio', () => {
    expect(operatingUnitHelpVariant({ isPracticeGroup: false, orgType: NETWORK })).toBe('portfolio')
  })
})

describe('OperatingUnitsHelpDialog', () => {
  it('practice variant has no spanning diagram or This practice group', async () => {
    const user = userEvent.setup()
    renderHelp({ variant: 'practice' })
    await user.click(screen.getByRole('button', { name: 'Help: Operating units' }))
    expect(await screen.findByRole('heading', { name: 'Operating units' })).toBeInTheDocument()
    expect(screen.getByText(/for example a region or brand/i)).toBeInTheDocument()
    expect(screen.queryByText(/needs operating unit/i)).toBeNull()
    expect(screen.queryByText(/yet/i)).toBeNull()
    expect(screen.queryByTestId('ou-help-diagram')).not.toBeInTheDocument()
    expect(screen.queryByText(/This practice group/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Read the full guide' })).not.toBeInTheDocument()
  })

  it('portfolio variant has no spanning diagram or This practice group', async () => {
    const user = userEvent.setup()
    renderHelp({ variant: 'portfolio' })
    await user.click(screen.getByRole('button', { name: 'Help: Operating units' }))
    expect(await screen.findByText(/across owned practices/i)).toBeInTheDocument()
    expect(screen.getByText(/may or may not belong to a unit/i)).toBeInTheDocument()
    expect(screen.queryByText(/yet/i)).toBeNull()
    expect(screen.queryByTestId('ou-help-diagram')).not.toBeInTheDocument()
    expect(screen.queryByText(/This practice group/i)).not.toBeInTheDocument()
  })

  it('practice-group variant shows the Riverton diagram and This practice group', async () => {
    const user = userEvent.setup()
    renderHelp({ variant: 'practiceGroup', showOperatorDocsLink: true })
    await user.click(screen.getByRole('button', { name: 'Help: Operating units' }))
    expect(await screen.findByTestId('ou-help-diagram')).toBeInTheDocument()
    expect(screen.getByText('Riverton')).toBeInTheDocument()
    expect(screen.getByText(/This practice group/i)).toBeInTheDocument()
    expect(screen.getByText(/\(preferred\)/)).toBeInTheDocument()
    expect(screen.getByText(/may or may not belong to a unit/i)).toBeInTheDocument()
    expect(screen.queryByText(/does not have a unit yet/i)).toBeNull()
    expect(screen.queryByText(/yet/i)).toBeNull()
    const guide = screen.getByRole('link', { name: 'Read the full guide' })
    expect(guide).toHaveAttribute(
      'href',
      '/admin/docs/iwms-operations-and-portfolio-scoping#2a-within-practice-grouping-operating-units--tags',
    )
  })
})
