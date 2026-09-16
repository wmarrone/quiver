import { FinancialRollupTable } from '@/components/financial/FinancialRollupTable'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

describe('FinancialRollupTable net delivered', () => {
  it('shows same-month delivered plus signed adjustments, not abs', () => {
    render(
      <FinancialRollupTable
        nodes={[
          {
            id: 'loc:main',
            parentId: null,
            kind: 'location',
            slug: 'main',
            name: 'Main Clinic',
            unattributed: false,
            timeZone: 'America/Chicago',
            invoicedCents: '0',
            deliveredCents: '1000',
            deliveredUnverifiedCents: '0',
            collectedCents: '0',
            adjustmentCents: '-200',
          },
        ]}
      />,
    )
    expect(screen.getByText('$8.00')).toBeInTheDocument()
    expect(
      screen.getByText(/not write-offs on these deliveries/i),
    ).toBeInTheDocument()
  })
})
