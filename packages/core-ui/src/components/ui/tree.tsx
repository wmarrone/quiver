import * as React from 'react'
import { ChevronRightIcon } from 'lucide-react'

import { cn } from '@quiver/core-ui/lib/utils'

export type TreeVariant = 'list' | 'table'

type TreeContextValue = {
  selectedId: string | null
  onSelectedIdChange: (id: string) => void
  expandedIds: ReadonlySet<string>
  setExpanded: (id: string, expanded: boolean) => void
  focusedId: string | null
  setFocusedId: (id: string | null) => void
  rootRef: React.RefObject<HTMLElement | null>
  variant: TreeVariant
}

const TreeContext = React.createContext<TreeContextValue | null>(null)
const TreeDepthContext = React.createContext(0)

function useTreeContext(): TreeContextValue {
  const ctx = React.useContext(TreeContext)
  if (ctx == null) {
    throw new Error('Tree components must be used within <Tree>')
  }
  return ctx
}

export type TreeProps = {
  selectedId: string | null
  onSelectedIdChange: (id: string) => void
  expandedIds: readonly string[]
  onExpandedIdsChange: (ids: string[]) => void
  /** `list` (default) renders a div tree; `table` renders a tbody for use inside a treegrid table. */
  variant?: TreeVariant
  children?: React.ReactNode
  className?: string
  onKeyDown?: React.KeyboardEventHandler<HTMLElement>
} & Omit<React.HTMLAttributes<HTMLElement>, 'children' | 'onKeyDown'>

function Tree({
  selectedId,
  onSelectedIdChange,
  expandedIds,
  onExpandedIdsChange,
  variant = 'list',
  className,
  children,
  onKeyDown,
  ...props
}: TreeProps) {
  const rootRef = React.useRef<HTMLElement | null>(null)
  const [focusedId, setFocusedId] = React.useState<string | null>(selectedId)

  const expandedSet = React.useMemo(() => new Set(expandedIds), [expandedIds])

  const setExpanded = React.useCallback(
    (id: string, expanded: boolean) => {
      const next = new Set(expandedIds)
      if (expanded) next.add(id)
      else next.delete(id)
      onExpandedIdsChange([...next])
    },
    [expandedIds, onExpandedIdsChange],
  )

  const ctx = React.useMemo(
    (): TreeContextValue => ({
      selectedId,
      onSelectedIdChange,
      expandedIds: expandedSet,
      setExpanded,
      focusedId,
      setFocusedId,
      rootRef,
      variant,
    }),
    [selectedId, onSelectedIdChange, expandedSet, setExpanded, focusedId, variant],
  )

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    onKeyDown?.(event)
    if (event.defaultPrevented) return

    const root = rootRef.current
    if (root == null) return

    const items = [...root.querySelectorAll<HTMLElement>('[data-slot="tree-item"]')]
    if (items.length === 0) return

    const active = document.activeElement
    const currentIndex = items.findIndex((el) => el === active || el.contains(active))
    const index =
      currentIndex >= 0 ? currentIndex : items.findIndex((el) => el.dataset.id === selectedId)
    const current = index >= 0 ? items[index]! : items[0]!
    const currentId = current.dataset.id
    if (currentId == null) return

    const focusItem = (el: HTMLElement) => {
      el.focus()
      const id = el.dataset.id
      if (id != null) setFocusedId(id)
    }

    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault()
        const next = items[Math.min(items.length - 1, Math.max(0, index) + 1)]
        if (next != null) focusItem(next)
        break
      }
      case 'ArrowUp': {
        event.preventDefault()
        const prev = items[Math.max(0, (index >= 0 ? index : 0) - 1)]
        if (prev != null) focusItem(prev)
        break
      }
      case 'ArrowRight': {
        event.preventDefault()
        if (current.dataset.leaf === 'true') break
        if (!expandedSet.has(currentId)) {
          setExpanded(currentId, true)
          break
        }
        const next = items[index + 1]
        if (next != null && Number(next.dataset.depth) > Number(current.dataset.depth)) {
          focusItem(next)
        }
        break
      }
      case 'ArrowLeft': {
        event.preventDefault()
        if (current.dataset.leaf !== 'true' && expandedSet.has(currentId)) {
          setExpanded(currentId, false)
          break
        }
        const currentDepth = Number(current.dataset.depth)
        for (let i = index - 1; i >= 0; i--) {
          const candidate = items[i]!
          if (Number(candidate.dataset.depth) < currentDepth) {
            focusItem(candidate)
            break
          }
        }
        break
      }
      case 'Enter':
      case ' ': {
        event.preventDefault()
        onSelectedIdChange(currentId)
        break
      }
      default:
        break
    }
  }

  const sharedProps = {
    ref: rootRef as React.Ref<HTMLDivElement & HTMLTableSectionElement>,
    'data-slot': 'tree' as const,
    'data-variant': variant,
    className:
      variant === 'table'
        ? cn('[&_tr:last-child]:border-0', className)
        : cn('flex w-full flex-col gap-0.5', className),
    onKeyDown: handleKeyDown,
    ...props,
  }

  return (
    <TreeContext.Provider value={ctx}>
      <TreeDepthContext.Provider value={0}>
        {variant === 'table' ? (
          <tbody role="rowgroup" {...sharedProps}>
            {children}
          </tbody>
        ) : (
          <div role="tree" {...sharedProps}>
            {children}
          </div>
        )}
      </TreeDepthContext.Provider>
    </TreeContext.Provider>
  )
}

type TreeItemActionsProps = React.ComponentProps<'div'>

function TreeItemActions({ className, onClick, children, ...props }: TreeItemActionsProps) {
  const tree = useTreeContext()
  const stop = {
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      e.stopPropagation()
      onClick?.(e as React.MouseEvent<HTMLDivElement>)
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => e.stopPropagation(),
  }

  if (tree.variant === 'table') {
    return (
      <td
        data-slot="tree-item-actions"
        className={cn(
          'bg-background sticky right-0 z-30 whitespace-nowrap border-l p-2 align-middle',
          className,
        )}
        {...stop}
      >
        <div className="flex items-center justify-end gap-1">{children}</div>
      </td>
    )
  }

  return (
    <div
      data-slot="tree-item-actions"
      className={cn('ml-auto flex shrink-0 items-center gap-1', className)}
      onClick={stop.onClick}
      onKeyDown={stop.onKeyDown}
      {...props}
    >
      {children}
    </div>
  )
}

TreeItemActions.displayName = 'TreeItemActions'

function isTreeItemActionsElement(
  child: React.ReactNode,
): child is React.ReactElement<React.ComponentProps<typeof TreeItemActions>> {
  return (
    React.isValidElement(child) &&
    (child.type === TreeItemActions ||
      (typeof child.type === 'function' &&
        'displayName' in child.type &&
        (child.type as { displayName?: string }).displayName === 'TreeItemActions'))
  )
}

export type TreeItemProps = Omit<React.ComponentProps<'div'>, 'id' | 'children'> & {
  id: string
  label: React.ReactNode
  icon?: React.ReactNode
  /** When true, the item cannot expand and shows no chevron. */
  isLeaf?: boolean
  /** Trailing cells for `variant="table"` (typically `TableCell` nodes). */
  cells?: React.ReactNode
  children?: React.ReactNode
}

function TreeItem({
  id,
  label,
  icon,
  isLeaf = false,
  cells,
  className,
  children,
  ...props
}: TreeItemProps) {
  const tree = useTreeContext()
  const depth = React.useContext(TreeDepthContext)
  const expanded = tree.expandedIds.has(id)
  const selected = tree.selectedId === id
  const tabIndex = tree.focusedId === id || (tree.focusedId == null && selected) ? 0 : -1

  const actions: React.ReactNode[] = []
  const nested: React.ReactNode[] = []
  React.Children.forEach(children, (child) => {
    if (isTreeItemActionsElement(child)) {
      actions.push(child)
    } else if (child != null && child !== false) {
      nested.push(child)
    }
  })

  const toggleExpanded = (event: React.MouseEvent | React.KeyboardEvent) => {
    event.stopPropagation()
    tree.setExpanded(id, !expanded)
  }

  const chevron = isLeaf ? (
    <span className="inline-flex size-6 shrink-0" aria-hidden />
  ) : (
    <button
      type="button"
      data-slot="tree-item-chevron"
      tabIndex={-1}
      aria-label={expanded ? 'Collapse' : 'Expand'}
      className="text-muted-foreground hover:text-foreground inline-flex size-6 shrink-0 items-center justify-center rounded-sm"
      onClick={toggleExpanded}
    >
      <ChevronRightIcon
        className={cn('size-3.5 transition-transform duration-150', expanded && 'rotate-90')}
      />
    </button>
  )

  const iconEl =
    icon != null ? (
      <span
        data-slot="tree-item-icon"
        className="text-muted-foreground inline-flex size-4 shrink-0 items-center justify-center [&_svg]:size-4"
      >
        {icon}
      </span>
    ) : null

  const nestedContent =
    !isLeaf && expanded && nested.length > 0 ? (
      <TreeDepthContext.Provider value={depth + 1}>{nested}</TreeDepthContext.Provider>
    ) : null

  if (tree.variant === 'table') {
    return (
      <>
        <tr
          role="row"
          data-slot="tree-item"
          data-id={id}
          data-depth={depth}
          data-leaf={isLeaf ? 'true' : 'false'}
          aria-level={depth + 1}
          aria-selected={selected}
          aria-expanded={isLeaf ? undefined : expanded}
          tabIndex={tabIndex}
          className={cn(
            'group/tree-item hover:bg-muted/60 data-[state=selected]:bg-muted border-b text-sm outline-none transition-colors',
            'focus-visible:border-ring focus-visible:ring-ring focus-visible:ring-offset-background focus-visible:ring-[3px] focus-visible:ring-offset-2',
            selected && 'bg-muted text-foreground',
            className,
          )}
          onClick={() => {
            tree.onSelectedIdChange(id)
            tree.setFocusedId(id)
          }}
          onFocus={() => tree.setFocusedId(id)}
          {...(props as React.HTMLAttributes<HTMLTableRowElement>)}
        >
          <td
            data-slot="tree-item-label-cell"
            className="bg-background sticky left-0 z-30 min-w-48 border-r p-2 align-middle"
            style={{ paddingLeft: `${0.5 + depth * 0.75}rem` }}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              {chevron}
              {iconEl}
              <span data-slot="tree-item-label" className="min-w-0 flex-1 text-left">
                {label}
              </span>
            </div>
          </td>
          {cells}
          {actions}
        </tr>
        {nestedContent}
      </>
    )
  }

  return (
    <div data-slot="tree-item-branch" className="flex flex-col gap-0.5">
      <div
        role="treeitem"
        data-slot="tree-item"
        data-id={id}
        data-depth={depth}
        data-leaf={isLeaf ? 'true' : 'false'}
        aria-level={depth + 1}
        aria-selected={selected}
        aria-expanded={isLeaf ? undefined : expanded}
        tabIndex={tabIndex}
        className={cn(
          'group/tree-item flex min-h-8 w-full cursor-default items-center gap-1.5 rounded-md px-2 py-1 text-sm outline-none',
          'hover:bg-muted/60 focus-visible:border-ring focus-visible:ring-ring focus-visible:ring-offset-background focus-visible:ring-[3px] focus-visible:ring-offset-2',
          selected && 'bg-muted text-foreground',
          className,
        )}
        style={{ paddingLeft: `${0.5 + depth * 0.75}rem` }}
        onClick={() => {
          tree.onSelectedIdChange(id)
          tree.setFocusedId(id)
        }}
        onFocus={() => tree.setFocusedId(id)}
        {...props}
      >
        {chevron}
        {iconEl}
        <span data-slot="tree-item-label" className="min-w-0 flex-1 text-left">
          {label}
        </span>
        {actions}
      </div>
      {nestedContent != null ? (
        <div role="group" data-slot="tree-group" className="flex flex-col gap-0.5">
          {nestedContent}
        </div>
      ) : null}
    </div>
  )
}

export { Tree, TreeItem, TreeItemActions }
