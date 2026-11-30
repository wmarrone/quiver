import type {
  DomainFilter,
  FocusFilter,
  KindFilter,
  MapFilterState,
  ReviewFilter,
  SurfaceFilter,
} from '@/lib/definitions/mapState'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@quiver/core-ui/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@quiver/core-ui/components/ui/tooltip'
import {
  DEFINITION_KINDS,
  DEFINITION_SURFACES,
  REVIEW_STATUSES,
  type FocusSet,
  type KpiHistoryDomain,
} from '@quiver/types'
import { Download, X } from 'lucide-react'
import { DOMAIN_LABEL, KIND_LABEL, REVIEW_LABEL, SURFACE_LABEL } from './definitionTokens'

type DefinitionsToolbarProps = {
  readonly filters: MapFilterState
  readonly effectiveFocus: FocusFilter
  readonly activeFocusSet: FocusSet | null
  readonly visibleCount: number
  readonly totalCount: number
  readonly catalogSearchMatchCount: number
  readonly availableDomains: readonly KpiHistoryDomain[]
  readonly canDownload: boolean
  readonly onFocusChange: (focus: FocusFilter) => void
  readonly onKindChange: (kind: KindFilter) => void
  readonly onSurfaceChange: (surface: SurfaceFilter) => void
  readonly onDomainChange: (domain: DomainFilter) => void
  readonly onReviewChange: (review: ReviewFilter) => void
  readonly onSearchChange: (q: string) => void
  readonly onClearFilters: () => void
  readonly onDownloadCsv: () => void
}

function FilterChip({
  label,
  removeAriaLabel,
  onRemove,
}: {
  readonly label: string
  readonly removeAriaLabel: string
  readonly onRemove: () => void
}) {
  return (
    <span className="border-border bg-card text-foreground inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs">
      <span>{label}</span>
      <button
        type="button"
        aria-label={removeAriaLabel}
        onClick={onRemove}
        className="text-muted-foreground hover:text-foreground focus-visible:outline-ring inline-flex size-4 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-1"
      >
        <X className="size-3" aria-hidden="true" />
      </button>
    </span>
  )
}

export function DefinitionsToolbar({
  filters,
  effectiveFocus,
  activeFocusSet,
  visibleCount,
  totalCount,
  catalogSearchMatchCount,
  availableDomains,
  canDownload,
  onFocusChange,
  onKindChange,
  onSurfaceChange,
  onDomainChange,
  onReviewChange,
  onSearchChange,
  onClearFilters,
  onDownloadCsv,
}: DefinitionsToolbarProps) {
  const trimmedQuery = filters.q.trim()

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Metric definitions</h1>
          <p className="text-muted-foreground text-sm">
            How rules, datapoints and KPIs depend on each other. Click any item to trace it.
          </p>
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!canDownload}
              onClick={onDownloadCsv}
            >
              <Download className="size-4" aria-hidden="true" />
              Download spreadsheet
            </Button>
          </TooltipTrigger>
          <TooltipContent>Download all definitions as CSV</TooltipContent>
        </Tooltip>
      </div>

      <div
        role="search"
        aria-label="Filter metric definitions"
        className="flex flex-wrap items-end gap-3"
      >
        <div className="flex flex-col gap-1">
          <Label id="definitions-focus-label">Default filter</Label>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={effectiveFocus}
            aria-labelledby="definitions-focus-label"
            onValueChange={(value) => {
              if (value === 'performance-4-5' || value === 'care-4-5' || value === 'all') {
                onFocusChange(value)
              }
            }}
          >
            <ToggleGroupItem value="performance-4-5">Performance 4-5</ToggleGroupItem>
            <ToggleGroupItem value="care-4-5">Care 4-5</ToggleGroupItem>
            <ToggleGroupItem value="all">All definitions</ToggleGroupItem>
          </ToggleGroup>
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="definitions-search">Search</Label>
          <Input
            id="definitions-search"
            type="search"
            value={filters.q}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Label, id, or definition…"
            className="w-60"
          />
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="definitions-kind">Kind</Label>
          <Select value={filters.kind} onValueChange={(value) => onKindChange(value as KindFilter)}>
            <SelectTrigger id="definitions-kind" className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              {DEFINITION_KINDS.map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {KIND_LABEL[kind]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="definitions-surface">Surface</Label>
          <Select
            value={filters.surface}
            onValueChange={(value) => onSurfaceChange(value as SurfaceFilter)}
          >
            <SelectTrigger id="definitions-surface" className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              {DEFINITION_SURFACES.map((surface) => (
                <SelectItem key={surface} value={surface}>
                  {SURFACE_LABEL[surface]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="definitions-domain">KPI domain</Label>
          <Select
            value={filters.domain}
            onValueChange={(value) => onDomainChange(value as DomainFilter)}
          >
            <SelectTrigger id="definitions-domain" className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              {availableDomains.map((domain) => (
                <SelectItem key={domain} value={domain}>
                  {DOMAIN_LABEL[domain]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="definitions-review">Review</Label>
          <Select
            value={filters.review}
            onValueChange={(value) => onReviewChange(value as ReviewFilter)}
          >
            <SelectTrigger id="definitions-review" className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              {REVIEW_STATUSES.map((status) => (
                <SelectItem key={status} value={status}>
                  {REVIEW_LABEL[status]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <Button type="button" variant="ghost" size="sm" onClick={onClearFilters}>
          Clear filters
        </Button>
      </div>

      <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
        <span>
          Showing {visibleCount} of {totalCount} definitions.
        </span>

        {activeFocusSet != null ? (
          <FilterChip
            label={`Default filter: ${activeFocusSet.label} and everything it depends on`}
            removeAriaLabel="Remove default filter"
            onRemove={() => onFocusChange('all')}
          />
        ) : null}

        {filters.kind !== 'all' ? (
          <FilterChip
            label={`Kind: ${KIND_LABEL[filters.kind]}`}
            removeAriaLabel="Remove Kind filter"
            onRemove={() => onKindChange('all')}
          />
        ) : null}

        {filters.surface !== 'all' ? (
          <FilterChip
            label={`Surface: ${SURFACE_LABEL[filters.surface]}`}
            removeAriaLabel="Remove Surface filter"
            onRemove={() => onSurfaceChange('all')}
          />
        ) : null}

        {filters.domain !== 'all' ? (
          <FilterChip
            label={`KPI domain: ${DOMAIN_LABEL[filters.domain]}`}
            removeAriaLabel="Remove KPI domain filter"
            onRemove={() => onDomainChange('all')}
          />
        ) : null}

        {filters.review !== 'all' ? (
          <FilterChip
            label={`Review: ${REVIEW_LABEL[filters.review]}`}
            removeAriaLabel="Remove Review filter"
            onRemove={() => onReviewChange('all')}
          />
        ) : null}

        {trimmedQuery.length > 0 ? (
          <FilterChip
            label={`Search: "${trimmedQuery}" (${catalogSearchMatchCount} ${catalogSearchMatchCount === 1 ? 'match' : 'matches'})`}
            removeAriaLabel="Clear search"
            onRemove={() => onSearchChange('')}
          />
        ) : null}
      </div>
    </div>
  )
}
