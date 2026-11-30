import { QueryError } from '@/components/common/QueryError'
import { DefinitionDetailPanel } from '@/components/definitions/DefinitionDetailPanel'
import { DefinitionsLegend } from '@/components/definitions/DefinitionsLegend'
import { DefinitionsMapCanvas } from '@/components/definitions/DefinitionsMapCanvas'
import { DefinitionsToolbar } from '@/components/definitions/DefinitionsToolbar'
import { FocusSetStrip } from '@/components/definitions/FocusSetStrip'
import { useDefinitions } from '@/hooks/useDefinitions'
import { downloadDefinitionsCsv } from '@/lib/definitions/definitionsCsv'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { TooltipProvider } from '@quiver/core-ui/components/ui/tooltip'
import { useCallback } from 'react'
import { useDefinitionsMapState } from './useDefinitionsMapState'

export default function DefinitionsRoute() {
  const listQuery = useDefinitions()
  const controller = useDefinitionsMapState(listQuery.data)

  const handleToggleNode = useCallback(
    (id: string) => {
      controller.selectNode(controller.selectedId === id ? null : id)
    },
    [controller],
  )

  const handleDownloadCsv = useCallback(() => {
    if (listQuery.data == null) return
    downloadDefinitionsCsv(listQuery.data, controller.view?.graph)
  }, [listQuery.data, controller.view?.graph])

  if (listQuery.isError) {
    return (
      <QueryError message="Could not load definitions." onRetry={() => void listQuery.refetch()} />
    )
  }

  if (listQuery.isLoading || listQuery.data == null || controller.view == null) {
    return (
      <div className="flex flex-col gap-4" role="status" aria-label="Loading">
        <div className="flex flex-col gap-2">
          <Skeleton
            role={undefined}
            aria-label={undefined}
            aria-hidden="true"
            className="h-8 w-56"
          />
          <Skeleton
            role={undefined}
            aria-label={undefined}
            aria-hidden="true"
            className="h-4 w-96"
          />
        </div>
        <div className="flex flex-wrap gap-3">
          <Skeleton
            role={undefined}
            aria-label={undefined}
            aria-hidden="true"
            className="h-9 w-72"
          />
          <Skeleton
            role={undefined}
            aria-label={undefined}
            aria-hidden="true"
            className="h-9 w-60"
          />
          <Skeleton
            role={undefined}
            aria-label={undefined}
            aria-hidden="true"
            className="h-9 w-32"
          />
        </div>
        <div className="grid grid-cols-5 gap-2.5 max-[1100px]:grid-cols-2">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton
              key={index}
              role={undefined}
              aria-label={undefined}
              aria-hidden="true"
              className="h-24 w-full"
            />
          ))}
        </div>
        <Skeleton
          role={undefined}
          aria-label={undefined}
          aria-hidden="true"
          className="h-96 w-full"
        />
      </div>
    )
  }

  const { view } = controller

  return (
    <TooltipProvider>
      <div className="flex flex-col gap-4">
        <DefinitionsToolbar
          filters={controller.filters}
          effectiveFocus={view.effectiveFocus}
          activeFocusSet={view.activeFocusSet}
          visibleCount={view.visibleItems.length}
          totalCount={listQuery.data.items.length}
          catalogSearchMatchCount={view.catalogSearchMatchIds.size}
          availableDomains={view.availableDomains}
          canDownload={listQuery.data.items.length > 0}
          onFocusChange={controller.setFocus}
          onKindChange={controller.setKind}
          onSurfaceChange={controller.setSurface}
          onDomainChange={controller.setDomain}
          onReviewChange={controller.setReview}
          onSearchChange={controller.setSearch}
          onClearFilters={controller.clearFilters}
          onDownloadCsv={handleDownloadCsv}
        />

        {view.activeFocusSet != null ? (
          <FocusSetStrip
            focusSet={view.activeFocusSet}
            byId={view.graph.byId}
            onSelectNode={(id) => controller.selectNode(id)}
          />
        ) : null}

        <DefinitionsLegend />

        <div className="border-border flex min-h-[560px] items-start border-t">
          <DefinitionsMapCanvas
            view={view}
            totalCatalogCount={listQuery.data.items.length}
            onToggleNode={handleToggleNode}
            onFocusChange={controller.setFocus}
            onClearFilters={controller.clearFilters}
          />
          <DefinitionDetailPanel
            response={listQuery.data}
            view={view}
            whatBreaks={controller.whatBreaks}
            onWhatBreaksChange={controller.setWhatBreaks}
            onSelectNode={controller.selectNode}
          />
        </div>
      </div>
    </TooltipProvider>
  )
}
