import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { Table, TableCell, TableHead, TableHeader, TableRow } from '../table'
import { Tree, TreeItem, TreeItemActions } from '../tree'

function ControlledTree({ onSelectedIdChange }: { onSelectedIdChange?: (id: string) => void }) {
  const [selectedId, setSelectedId] = useState<string | null>('root')
  const [expandedIds, setExpandedIds] = useState<string[]>(['root'])
  return (
    <Tree
      selectedId={selectedId}
      onSelectedIdChange={(id) => {
        setSelectedId(id)
        onSelectedIdChange?.(id)
      }}
      expandedIds={expandedIds}
      onExpandedIdsChange={setExpandedIds}
    >
      <TreeItem id="root" label="Root">
        <TreeItemActions>
          <button type="button">Root action</button>
        </TreeItemActions>
        <TreeItem id="child" label="Child">
          <TreeItem id="leaf" label="Leaf" isLeaf />
        </TreeItem>
      </TreeItem>
    </Tree>
  )
}

describe('Tree', () => {
  it('selects an item when its row is clicked', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    render(<ControlledTree onSelectedIdChange={onSelect} />)

    await user.click(screen.getByText('Child'))
    expect(onSelect).toHaveBeenCalledWith('child')
    expect(screen.getByRole('treeitem', { name: /Child/i })).toHaveAttribute(
      'aria-selected',
      'true',
    )
  })

  it('expands and collapses a folder via the chevron', async () => {
    const user = userEvent.setup()
    render(<ControlledTree />)

    expect(screen.getByText('Child')).toBeInTheDocument()
    const collapse = screen.getByRole('button', { name: 'Collapse' })
    await user.click(collapse)
    expect(screen.queryByText('Child')).not.toBeInTheDocument()

    const expand = screen.getByRole('button', { name: 'Expand' })
    await user.click(expand)
    expect(screen.getByText('Child')).toBeInTheDocument()
  })

  it('does not render a chevron for leaf items', async () => {
    const user = userEvent.setup()
    render(<ControlledTree />)

    const childRow = screen.getByRole('treeitem', { name: /Child/i })
    const childChevron = childRow.querySelector('[data-slot="tree-item-chevron"]')
    expect(childChevron).not.toBeNull()
    await user.click(childChevron!)

    const leaf = screen.getByRole('treeitem', { name: /Leaf/i })
    expect(leaf.querySelector('[data-slot="tree-item-chevron"]')).toBeNull()
    expect(leaf).toHaveAttribute('data-leaf', 'true')
  })

  it('does not change selection when TreeItemActions is clicked', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    render(<ControlledTree onSelectedIdChange={onSelect} />)

    onSelect.mockClear()
    await user.click(screen.getByRole('button', { name: 'Root action' }))
    expect(onSelect).not.toHaveBeenCalled()
    expect(screen.getByRole('treeitem', { name: /Root/i })).toHaveAttribute('aria-selected', 'true')
  })

  it('renders a treegrid table variant with row roles', async () => {
    const user = userEvent.setup()
    function TableTree() {
      const [selectedId, setSelectedId] = useState<string | null>('root')
      const [expandedIds, setExpandedIds] = useState<string[]>(['root'])
      return (
        <Table role="treegrid" aria-label="Demo treegrid">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Value</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <Tree
            variant="table"
            selectedId={selectedId}
            onSelectedIdChange={setSelectedId}
            expandedIds={expandedIds}
            onExpandedIdsChange={setExpandedIds}
          >
            <TreeItem id="root" label="Root" cells={<TableCell>100</TableCell>}>
              <TreeItemActions>
                <button type="button">Root action</button>
              </TreeItemActions>
              <TreeItem id="child" label="Child" isLeaf cells={<TableCell>50</TableCell>}>
                <TreeItemActions>
                  <button type="button">Child action</button>
                </TreeItemActions>
              </TreeItem>
            </TreeItem>
          </Tree>
        </Table>
      )
    }

    render(<TableTree />)

    expect(screen.getByRole('treegrid', { name: 'Demo treegrid' })).toBeInTheDocument()
    const root = screen.getByRole('row', { name: /Root/i })
    expect(root).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('row', { name: /Child/i })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Collapse' }))
    expect(screen.queryByRole('row', { name: /Child/i })).not.toBeInTheDocument()
  })
})
