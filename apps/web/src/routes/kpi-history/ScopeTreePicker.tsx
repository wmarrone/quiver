import { Button } from '@quiver/core-ui/components/ui/button'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@quiver/core-ui/components/ui/popover'
import { Tree, TreeItem } from '@quiver/core-ui/components/ui/tree'
import type { KpiHistoryTreeNode } from '@quiver/types'
import { Folder, FolderOpen, MapPin } from 'lucide-react'
import { useMemo, useState } from 'react'
import { childrenById, parentById, scopeCheckState, toggleScopeNode } from './scopeSelection'

const KIND_LABEL: Record<KpiHistoryTreeNode['kind'], string> = {
  root: 'Organization',
  network: 'Network',
  practice: 'Practice',
  operating_unit: 'Operating unit',
  location: 'Location',
  unattributed: 'Unattributed',
  granted_locations: 'Your locations',
}

function summary(nodes: readonly KpiHistoryTreeNode[], selected: readonly string[]): string {
  if (selected.length === 0) return 'Select scope'
  if (selected.length === 1) {
    const node = nodes.find((row) => row.id === selected[0])
    return node == null ? '1 selected' : node.name
  }
  return `${selected.length} selected`
}

export function ScopeTreePicker({
  nodes,
  selected,
  onSelected,
}: {
  nodes: readonly KpiHistoryTreeNode[]
  selected: readonly string[]
  onSelected: (ids: string[]) => void
}) {
  const byId = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes])
  const parents = useMemo(() => parentById(nodes), [nodes])
  const children = useMemo(() => childrenById(nodes), [nodes])
  const [expanded, setExpanded] = useState<string[]>(() =>
    nodes.filter((node) => (children.get(node.id)?.length ?? 0) > 0).map((node) => node.id),
  )
  const roots = nodes.filter((node) => node.parentId == null)

  return (
    <div className="flex flex-col gap-1">
      <Label id="kpi-history-scope-label">Scope</Label>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            className="w-72 justify-start"
            aria-labelledby="kpi-history-scope-label"
          >
            <span className="truncate">{summary(nodes, selected)}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="max-h-96 w-96 overflow-y-auto">
          <Tree
            selectedId={null}
            onSelectedIdChange={() => undefined}
            expandedIds={expanded}
            onExpandedIdsChange={setExpanded}
            aria-label="KPI history scope"
          >
            {roots.map((node) => (
              <ScopeBranch
                key={node.id}
                node={node}
                byId={byId}
                children={children}
                expanded={expanded}
                selected={selected}
                parents={parents}
                onToggle={(id) => onSelected(toggleScopeNode(selected, id, parents, children))}
              />
            ))}
          </Tree>
        </PopoverContent>
      </Popover>
    </div>
  )
}

function ScopeBranch({
  node,
  byId,
  children,
  expanded,
  selected,
  parents,
  onToggle,
}: {
  node: KpiHistoryTreeNode
  byId: ReadonlyMap<string, KpiHistoryTreeNode>
  children: Map<string, string[]>
  expanded: readonly string[]
  selected: readonly string[]
  parents: Map<string, string | null>
  onToggle: (id: string) => void
}) {
  const childIds = children.get(node.id) ?? []
  const open = expanded.includes(node.id)
  const checked = scopeCheckState(node.id, selected, parents, children)
  const name = node.inactive ? `${node.name} (inactive)` : node.name
  const leaf = node.kind === 'location' || node.kind === 'unattributed'
  return (
    <TreeItem
      id={node.id}
      isLeaf={childIds.length === 0}
      icon={leaf ? <MapPin /> : open ? <FolderOpen /> : <Folder />}
      label={
        <span className="flex min-w-0 items-center gap-2">
          <Checkbox
            checked={checked}
            aria-label={name}
            onClick={(event) => event.stopPropagation()}
            onCheckedChange={() => onToggle(node.id)}
          />
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium">{name}</span>
            <span className="text-muted-foreground text-xs font-normal">
              {KIND_LABEL[node.kind]}
            </span>
          </span>
        </span>
      }
    >
      {childIds.map((id) => {
        const child = byId.get(id)
        if (child == null) return null
        return (
          <ScopeBranch
            key={child.id}
            node={child}
            byId={byId}
            children={children}
            expanded={expanded}
            selected={selected}
            parents={parents}
            onToggle={onToggle}
          />
        )
      })}
    </TreeItem>
  )
}
