import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../table'

describe('Table frozen column', () => {
  it('keeps every frozen cell state opaque so scrolled columns do not show through', () => {
    render(
      <Table accessibleName="Frozen">
        <TableHeader>
          <TableRow>
            <TableHead sticky="left">Name</TableHead>
            <TableHead>Value</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell sticky="left">North</TableCell>
            <TableCell>1</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    )
    const frozen = screen.getByRole('cell', { name: 'North' })
    expect(frozen).toHaveClass('sticky', 'left-0', 'bg-card')
    // A fractional bg-*/NN utility is translucent. It must not be set on any state.
    expect(frozen.className).not.toMatch(/bg-[a-z-]+\/\d+/)
    expect(frozen.className).toContain('group-hover/row:bg-[color-mix(')
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveClass('bg-background')
  })
})
