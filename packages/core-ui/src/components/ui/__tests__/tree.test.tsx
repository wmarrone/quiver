import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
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
})
