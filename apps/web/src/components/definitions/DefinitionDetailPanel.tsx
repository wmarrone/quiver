import type { MapView } from '@/lib/definitions/mapState'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Callout, CalloutDescription } from '@quiver/core-ui/components/ui/callout'
import type { DefinitionListItem, DefinitionsListResponse } from '@quiver/types'
import { X } from 'lucide-react'
import { DefinitionMetadataList } from './DefinitionMetadataList'
import { DependencyLinkList } from './DependencyLinkList'
import { SourceProvenanceSection } from './SourceProvenanceSection'
import { WhatBreaksSection } from './WhatBreaksSection'
import {
  FOCUS_BADGE_LABEL,
  FOCUS_BADGE_VARIANT,
  KIND_LABEL,
  REVIEW_BADGE_VARIANT,
  REVIEW_LABEL,
  SURFACE_LABEL,
} from './definitionTokens'

type DefinitionDetailPanelProps = {
  readonly response: DefinitionsListResponse
  readonly view: MapView
  readonly whatBreaks: boolean
  readonly onWhatBreaksChange: (checked: boolean) => void
  readonly onSelectNode: (id: string | null) => void
}

const ASIDE_CLASS =
  'border-border bg-card sticky top-0 max-h-[calc(100vh-40px)] w-[380px] max-[1100px]:w-[320px] shrink-0 overflow-y-auto border-l p-4'

export function DefinitionDetailPanel({
  response,
  view,
  whatBreaks,
  onWhatBreaksChange,
  onSelectNode,
}: DefinitionDetailPanelProps) {
  const selectedItem =
    view.resolvedSelectedId != null ? (view.graph.byId.get(view.resolvedSelectedId) ?? null) : null

  if (selectedItem == null) {
    const kpiCount = response.items.filter((d) => d.kind === 'kpi').length
    const dpCount = response.items.filter((d) => d.kind === 'datapoint').length
    const ruleCount = response.items.filter((d) => d.kind === 'rule').length
    const provisionalCount = response.items.filter(
      (d) => d.reviewStatus === 'provisional-pending-sme',
    ).length

    return (
      <aside aria-label="Definition details" aria-live="polite" className={ASIDE_CLASS}>
        <div className="flex flex-col gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Select a definition</h2>
            <p className="text-muted-foreground mt-1 text-sm">
              Click any rule, datapoint or KPI to see what it depends on (blue), what it feeds
              (amber), and how many KPIs it moves. Press Esc to clear.
            </p>
          </div>

          {view.activeFocusSet != null ? (
            <Callout variant="info">
              <CalloutDescription>
                The default filter{' '}
                <strong className="text-foreground font-semibold">
                  {view.activeFocusSet.label}
                </strong>{' '}
                is on. It shows the KPIs mapped to the {view.activeFocusSet.label} items and
                everything they depend on. Switch to All definitions or remove the filter chip to
                see the full catalog.
              </CalloutDescription>
            </Callout>
          ) : null}

          <div>
            <h3 className="text-muted-foreground mb-2 text-xs font-semibold uppercase tracking-wide">
              Catalog
            </h3>
            <dl className="grid grid-cols-[120px_1fr] gap-x-2.5 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Definitions</dt>
              <dd>{response.items.length}</dd>
              <dt className="text-muted-foreground">KPIs</dt>
              <dd>{kpiCount}</dd>
              <dt className="text-muted-foreground">Datapoints</dt>
              <dd>{dpCount}</dd>
              <dt className="text-muted-foreground">Rules</dt>
              <dd>{ruleCount}</dd>
              <dt className="text-muted-foreground">Provisional</dt>
              <dd>{provisionalCount}</dd>
              <dt className="text-muted-foreground">Version</dt>
              <dd>{response.definitionVersion}</dd>
            </dl>
          </div>
        </div>
      </aside>
    )
  }

  return (
    <aside aria-label="Definition details" aria-live="polite" className={ASIDE_CLASS}>
      <SelectedDefinitionBody
        item={selectedItem}
        view={view}
        whatBreaks={whatBreaks}
        onWhatBreaksChange={onWhatBreaksChange}
        onSelectNode={onSelectNode}
      />
    </aside>
  )
}

function SelectedDefinitionBody({
  item,
  view,
  whatBreaks,
  onWhatBreaksChange,
  onSelectNode,
}: {
  readonly item: DefinitionListItem
  readonly view: MapView
  readonly whatBreaks: boolean
  readonly onWhatBreaksChange: (checked: boolean) => void
  readonly onSelectNode: (id: string | null) => void
}) {
  const directInputs = view.graph.directInputs(item.id)
  const directDependents = view.graph.directDependents(item.id)
  const impact = view.graph.downstreamImpact(item.id)
  const provisionalUpstream = view.graph.provisionalUpstreamOf(item.id)
  const memberships = view.membershipsById.get(item.id) ?? []

  const allUpstream = [...view.upstreamIds]
    .map((id) => view.graph.byId.get(id))
    .filter((node): node is DefinitionListItem => node != null)
    .sort((a, b) => a.label.localeCompare(b.label))

  const showWhatBreaksToggle = item.kind !== 'kpi' || impact.kpis.length > 0

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary">{KIND_LABEL[item.kind]}</Badge>
          <Badge variant={REVIEW_BADGE_VARIANT[item.reviewStatus]}>
            {REVIEW_LABEL[item.reviewStatus]}
          </Badge>
          {item.surfaces.length > 0 ? (
            item.surfaces.map((surface) => (
              <Badge key={surface} variant="outline">
                {SURFACE_LABEL[surface]}
              </Badge>
            ))
          ) : (
            <Badge variant="outline" className="text-muted-foreground">
              No surface
            </Badge>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Clear selection"
          onClick={() => onSelectNode(null)}
        >
          <X className="size-3.5" aria-hidden="true" />
        </Button>
      </div>

      <div>
        <h2 className="text-lg font-semibold tracking-tight">{item.label}</h2>
        <code className="text-muted-foreground break-all text-xs">{item.id}</code>
      </div>

      {memberships.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {memberships.map((m) => (
            <Badge key={`${m.focusSetId}-${m.rank}`} variant={FOCUS_BADGE_VARIANT[m.badgeStatus]}>
              {m.focusSetLabel} #{m.rank} {m.itemLabel} · {FOCUS_BADGE_LABEL[m.badgeStatus]}
            </Badge>
          ))}
        </div>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <h3 className="text-muted-foreground text-xs font-semibold uppercase tracking-wide">
          {item.kind === 'kpi' ? 'Definition and formula' : 'Definition'}
        </h3>
        <p className="bg-muted rounded-lg px-3 py-2.5 text-sm leading-relaxed">
          {item.plainLanguage}
        </p>
      </div>

      <SourceProvenanceSection
        item={item}
        graph={view.graph}
        visibleIds={view.visibleIds}
        onSelectNode={(id) => onSelectNode(id)}
      />

      <div className="border-border flex items-baseline gap-2.5 rounded-lg border px-3 py-2.5">
        <span className="text-3xl font-semibold tracking-tight">{impact.kpis.length}</span>
        <span className="text-sm leading-snug">
          {impact.kpis.length === 1 ? 'KPI' : 'KPIs'} downstream
          {item.kind === 'kpi' ? ' (built on this KPI)' : ''}. {impact.otherCount} other{' '}
          {impact.otherCount === 1 ? 'definition' : 'definitions'} in between.
        </span>
      </div>

      {showWhatBreaksToggle ? (
        <WhatBreaksSection
          item={item}
          downstreamKpis={impact.kpis}
          visibleIds={view.visibleIds}
          whatBreaks={whatBreaks}
          onWhatBreaksChange={onWhatBreaksChange}
          onSelectNode={(id) => onSelectNode(id)}
        />
      ) : null}

      {item.kind === 'kpi' && provisionalUpstream.length > 0 ? (
        <Callout variant="warning">
          <CalloutDescription>
            Built on {provisionalUpstream.length} provisional{' '}
            {provisionalUpstream.length === 1 ? 'definition' : 'definitions'} pending SME review:{' '}
            {provisionalUpstream.map((prov, index) => (
              <span key={prov.id}>
                {index > 0 ? ', ' : ''}
                <button
                  type="button"
                  onClick={() => onSelectNode(prov.id)}
                  className="focus-visible:outline-ring font-medium underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  {prov.label}
                </button>
              </span>
            ))}
            .
          </CalloutDescription>
        </Callout>
      ) : null}

      <DefinitionMetadataList item={item} />

      <DependencyLinkList
        title="Built from"
        items={directInputs}
        visibleIds={view.visibleIds}
        onSelectNode={(id) => onSelectNode(id)}
      />
      <DependencyLinkList
        title="Feeds directly"
        items={directDependents}
        visibleIds={view.visibleIds}
        onSelectNode={(id) => onSelectNode(id)}
      />
      <DependencyLinkList
        title="All upstream"
        items={allUpstream}
        visibleIds={view.visibleIds}
        onSelectNode={(id) => onSelectNode(id)}
      />
      <DependencyLinkList
        title="All downstream KPIs"
        items={impact.kpis}
        visibleIds={view.visibleIds}
        onSelectNode={(id) => onSelectNode(id)}
      />
    </div>
  )
}
