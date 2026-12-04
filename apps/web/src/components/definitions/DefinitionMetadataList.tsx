import type { DefinitionListItem } from '@quiver/types'

export function DefinitionMetadataList({ item }: { readonly item: DefinitionListItem }) {
  return (
    <dl className="grid grid-cols-[120px_1fr] gap-x-2.5 gap-y-1 text-sm">
      <dt className="text-muted-foreground">Unit</dt>
      <dd>{item.unit}</dd>
      <dt className="text-muted-foreground">Grain</dt>
      <dd>{item.grain}</dd>
      <dt className="text-muted-foreground">Channel</dt>
      <dd>{item.axis === 'none' ? '—' : item.axis}</dd>
      <dt className="text-muted-foreground">Bucket date</dt>
      <dd>{item.bucketDate}</dd>
      <dt className="text-muted-foreground">Completion</dt>
      <dd>{item.completionClock}</dd>
      <dt className="text-muted-foreground">Effective date</dt>
      <dd>{item.effectiveDate}</dd>
      <dt className="text-muted-foreground">Version</dt>
      <dd>{item.version}</dd>
      <dt className="text-muted-foreground">Quiver API fields</dt>
      <dd className="break-words">{item.fields.length > 0 ? item.fields.join(', ') : 'None'}</dd>
      {item.kpi != null ? (
        <>
          <dt className="text-muted-foreground">Domain</dt>
          <dd>{item.kpi.domain}</dd>
          <dt className="text-muted-foreground">Class</dt>
          <dd>{item.kpi.kpiClass}</dd>
          <dt className="text-muted-foreground">Direction</dt>
          <dd>{item.kpi.direction}</dd>
          <dt className="text-muted-foreground">Pooling</dt>
          <dd>
            {item.kpi.poolingNotes.length > 0
              ? `${item.kpi.poolingKind}. ${item.kpi.poolingNotes}`
              : item.kpi.poolingKind}
          </dd>
          {item.kpi.alignmentNotice != null ? (
            <>
              <dt className="text-muted-foreground">Notice</dt>
              <dd>{item.kpi.alignmentNotice}</dd>
            </>
          ) : null}
        </>
      ) : null}
      <dt className="text-muted-foreground">Target</dt>
      <dd className="text-muted-foreground">Not in the model yet</dd>
      <dt className="text-muted-foreground">Owner</dt>
      <dd className="text-muted-foreground">Not in the model yet</dd>
    </dl>
  )
}
