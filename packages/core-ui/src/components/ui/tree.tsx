import * as React from 'react'
import { ChevronRightIcon } from 'lucide-react'

import { cn } from '@quiver/core-ui/lib/utils'

type TreeContextValue = {
  selectedId: string | null
  onSelectedIdChange: (id: string) => void
  expandedIds: ReadonlySet<string>
  setExpanded: (id: string, expanded: boolean) => void
  focusedId: string | null
  setFocusedId: (id: string | null) => void
  rootRef: React.RefObject<HTMLDivElement | null>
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

export type TreeProps = Omit<React.ComponentProps<'div'>, 'children'> & {
  selectedId: string | null
  onSelectedIdChange: (id: string) => void
  expandedIds: readonly string[]
  onExpandedIdsChange: (ids: string[]) => void
  children?: React.ReactNode
}

function Tree({
  selectedId,
  onSelectedIdChange,
  expandedIds,
  onExpandedIdsChange,
  className,
  children,
  onKeyDown,
  ...props
}: TreeProps) {
  const rootRef = React.useRef<HTMLDivElement | null>(null)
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
    }),
    [selectedId, onSelectedIdChange, expandedSet, setExpanded, focusedId],
  )

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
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

  return (
    <TreeContext.Provider value={ctx}>
      <TreeDepthContext.Provider value={0}>
        <div
          ref={rootRef}
          role="tree"
          data-slot="tree"
          className={cn('flex w-full flex-col gap-0.5', className)}
          onKeyDown={handleKeyDown}
          {...props}
        >
          {children}
        </div>
      </TreeDepthContext.Provider>
    </TreeContext.Provider>
  )
}

function TreeItemActions({ className, onClick, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="tree-item-actions"
      className={cn('ml-auto flex shrink-0 items-center gap-1', className)}
      onClick={(e) => {
        e.stopPropagation()
        onClick?.(e)
      }}
      onKeyDown={(e) => e.stopPropagation()}
      {...props}
    />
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
  children?: React.ReactNode
}

function TreeItem({
  id,
  label,
  icon,
  isLeaf = false,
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
          'hover:bg-muted/60 focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]',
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
        {isLeaf ? (
          <span className="inline-flex size-4 shrink-0" aria-hidden />
        ) : (
          <button
            type="button"
            data-slot="tree-item-chevron"
            tabIndex={-1}
            aria-label={expanded ? 'Collapse' : 'Expand'}
            className="text-muted-foreground hover:text-foreground inline-flex size-4 shrink-0 items-center justify-center rounded-sm"
            onClick={toggleExpanded}
          >
            <ChevronRightIcon
              className={cn('size-3.5 transition-transform duration-150', expanded && 'rotate-90')}
            />
          </button>
        )}
        {icon != null ? (
          <span
            data-slot="tree-item-icon"
            className="text-muted-foreground inline-flex size-4 shrink-0 items-center justify-center [&_svg]:size-4"
          >
            {icon}
          </span>
        ) : null}
        <span data-slot="tree-item-label" className="min-w-0 flex-1 text-left">
          {label}
        </span>
        {actions}
      </div>
      {!isLeaf && expanded && nested.length > 0 ? (
        <div role="group" data-slot="tree-group" className="flex flex-col gap-0.5">
          <TreeDepthContext.Provider value={depth + 1}>{nested}</TreeDepthContext.Provider>
        </div>
      ) : null}
    </div>
  )
}

export { Tree, TreeItem, TreeItemActions }
