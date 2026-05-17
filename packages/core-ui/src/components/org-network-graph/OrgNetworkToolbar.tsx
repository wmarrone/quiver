import { RELATIONSHIP_CONTEXTS } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Slider } from '@quiver/core-ui/components/ui/slider'
import { cn } from '@quiver/core-ui/lib/utils'
import { LayoutGrid, Table2 } from 'lucide-react'
import type { OrgNetworkFilters, OrgNetworkLayoutMode } from './types.js'

type OrgNetworkToolbarProps = {
  filters: OrgNetworkFilters
  viewMode: 'graph' | 'table'
  showDepthControl: boolean
  onFiltersChange: (next: OrgNetworkFilters) => void
  onViewModeChange: (mode: 'graph' | 'table') => void
  className?: string
}

export function OrgNetworkToolbar({
  filters,
  viewMode,
  showDepthControl,
  onFiltersChange,
  onViewModeChange,
  className,
}: OrgNetworkToolbarProps) {
  const toggleContext = (key: string) => {
    const set = new Set(filters.contexts)
    if (set.has(key)) {
      set.delete(key)
    } else {
      set.add(key)
    }
    onFiltersChange({ ...filters, contexts: [...set] })
  }

  return (
    <div className={cn('flex flex-wrap items-end gap-4 border-b pb-3', className)}>
      <div className="space-y-1">
        <Label className="text-xs">Contexts</Label>
        <div className="flex flex-wrap gap-2">
          {RELATIONSHIP_CONTEXTS.map((c) => (
            <label key={c.key} className="flex items-center gap-1.5 text-xs">
              <Checkbox
                checked={filters.contexts.includes(c.key)}
                onCheckedChange={() => toggleContext(c.key)}
              />
              {c.name}
            </label>
          ))}
        </div>
      </div>

      {showDepthControl ? (
        <div className="min-w-[140px] space-y-1">
          <Label className="text-xs">Depth ({filters.depth})</Label>
          <Slider
            min={1}
            max={5}
            step={1}
            value={[filters.depth]}
            onValueChange={([v]) => {
              if (v != null) {
                onFiltersChange({ ...filters, depth: v })
              }
            }}
          />
        </div>
      ) : null}

      <label className="flex items-center gap-2 text-xs">
        <Checkbox
          checked={filters.hipaaBaOnly}
          onCheckedChange={(v) => onFiltersChange({ ...filters, hipaaBaOnly: v === true })}
        />
        HIPAA BA only
      </label>

      <label className="flex items-center gap-2 text-xs">
        <Checkbox
          checked={filters.hideDeactivated}
          onCheckedChange={(v) => onFiltersChange({ ...filters, hideDeactivated: v === true })}
        />
        Hide deactivated
      </label>

      <div className="flex gap-1">
        <Button
          type="button"
          size="sm"
          variant={filters.layout === 'hierarchical' ? 'default' : 'outline'}
          onClick={() => onFiltersChange({ ...filters, layout: 'hierarchical' })}
        >
          Hierarchical
        </Button>
        <Button
          type="button"
          size="sm"
          variant={filters.layout === 'force' ? 'default' : 'outline'}
          onClick={() => onFiltersChange({ ...filters, layout: 'force' as OrgNetworkLayoutMode })}
        >
          Force
        </Button>
      </div>

      <div className="ml-auto flex gap-1">
        <Button
          type="button"
          size="sm"
          variant={viewMode === 'graph' ? 'default' : 'outline'}
          onClick={() => onViewModeChange('graph')}
          aria-pressed={viewMode === 'graph'}
        >
          <LayoutGrid className="mr-1 size-3.5" />
          Graph
        </Button>
        <Button
          type="button"
          size="sm"
          variant={viewMode === 'table' ? 'default' : 'outline'}
          onClick={() => onViewModeChange('table')}
          aria-pressed={viewMode === 'table'}
        >
          <Table2 className="mr-1 size-3.5" />
          Table
        </Button>
      </div>
    </div>
  )
}
