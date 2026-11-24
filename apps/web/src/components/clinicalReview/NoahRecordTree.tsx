import { useNoahActionTree } from '@/hooks/useNoahClinicalReview'
import type { NoahClinicalReviewAction, NoahRecordTreeNode } from '@quiver/types'
import { ChevronRight } from 'lucide-react'
import { useState } from 'react'

const CUTOFF_TEXT = {
  node_limit: 'This branch stops at the node limit.',
  byte_limit: 'This branch stops at the size limit.',
  depth_limit: 'This branch stops at the depth limit.',
} as const

type NoahRecordTreeProps = {
  patientSlug: string
  action: NoahClinicalReviewAction
}

export function NoahRecordTree({ patientSlug, action }: NoahRecordTreeProps) {
  return (
    <div className="mt-2">
      {action.parseRejections?.map((rejection, index) => (
        <p
          key={`${rejection.reason}-${rejection.byteSize}-${index}`}
          className="text-muted-foreground mt-2 text-sm"
        >
          Parse rejected: {rejection.reason} ({rejection.byteSize} bytes).
        </p>
      ))}
      {action.presentation === 'stub' ? (
        <p className="text-muted-foreground mt-2 text-sm">Not displayed.</p>
      ) : null}
      {action.expandable === true ? (
        <StubExpand patientSlug={patientSlug} captureSlug={action.captureSlug} />
      ) : null}
      {action.outline != null && action.outline.length > 0 ? (
        <ul className="space-y-1.5">
          {action.outline.map((node, index) => (
            <TreeNode
              key={`${node.cursor ?? node.label}-${index}`}
              patientSlug={patientSlug}
              captureSlug={action.captureSlug}
              node={node}
            />
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function StubExpand({ patientSlug, captureSlug }: { patientSlug: string; captureSlug: string }) {
  const [expanded, setExpanded] = useState(false)
  const [fetched, setFetched] = useState(false)
  const query = useNoahActionTree(patientSlug, captureSlug, undefined, fetched)
  return (
    <div className="mt-2">
      <button
        type="button"
        className="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-5 items-center justify-center rounded"
        aria-label={expanded ? 'Collapse' : 'Expand'}
        aria-expanded={expanded}
        onClick={() => {
          setFetched(true)
          setExpanded((value) => !value)
        }}
      >
        <ChevronRight
          className={`size-4 transition-transform ${expanded ? 'rotate-90' : ''}`}
          aria-hidden="true"
        />
      </button>
      {expanded ? (
        <TreeQuery query={query} patientSlug={patientSlug} captureSlug={captureSlug} nested />
      ) : null}
    </div>
  )
}

function TreeNode({
  patientSlug,
  captureSlug,
  node,
}: {
  patientSlug: string
  captureSlug: string
  node: NoahRecordTreeNode
}) {
  const [expanded, setExpanded] = useState(false)
  const [fetched, setFetched] = useState(false)
  const query = useNoahActionTree(
    patientSlug,
    captureSlug,
    node.cursor,
    fetched && node.expandable === true && node.cursor != null,
  )
  if (node.encrypted === true) {
    return (
      <li className="flex items-center gap-1 text-sm">
        <span className="inline-block size-5 shrink-0" aria-hidden="true" />
        <span className="text-muted-foreground italic">Encrypted</span>
      </li>
    )
  }
  const canExpand = node.expandable === true && node.cursor != null
  const hasValue = node.value != null
  return (
    <li className="text-sm">
      <div className="flex items-start gap-1">
        {canExpand ? (
          <button
            type="button"
            className="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-5 shrink-0 items-center justify-center rounded"
            aria-label={expanded ? 'Collapse' : 'Expand'}
            aria-expanded={expanded}
            onClick={() => {
              setFetched(true)
              setExpanded((value) => !value)
            }}
          >
            <ChevronRight
              className={`size-4 transition-transform ${expanded ? 'rotate-90' : ''}`}
              aria-hidden="true"
            />
          </button>
        ) : (
          <span className="inline-block size-5 shrink-0" aria-hidden="true" />
        )}
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 leading-5">
          <span
            className={node.unknown === true || hasValue ? 'text-muted-foreground' : 'font-medium'}
          >
            {node.unparsed === true ? <span>Unparsed </span> : null}
            <span>
              {node.unknown === true || node.unparsed === true
                ? (node.recordedName ?? node.label)
                : node.label}
            </span>
            {hasValue ? <span aria-hidden="true">:</span> : null}
          </span>
          {hasValue ? <span>{String(node.value)}</span> : null}
          {node.unit?.kind === 'missing' ? (
            <span className="text-muted-foreground text-xs">Unit missing</span>
          ) : null}
          {node.unit?.kind === 'recorded' ? (
            <span className="text-muted-foreground text-xs">{node.unit.text}</span>
          ) : null}
          {node.unit?.kind === 'unrecognized' ? (
            <span className="text-muted-foreground text-xs">
              {node.unit.text} Unit unrecognized
            </span>
          ) : null}
          {node.unknown === true ? (
            <span className="text-muted-foreground/80 text-xs">not labeled yet</span>
          ) : null}
        </div>
      </div>
      {node.cutoff != null && node.expandable !== true ? (
        <p className="text-muted-foreground mt-0.5 pl-6 text-xs">
          {CUTOFF_TEXT[node.cutoff.reason]}
        </p>
      ) : null}
      {expanded ? (
        <TreeQuery query={query} patientSlug={patientSlug} captureSlug={captureSlug} nested />
      ) : null}
    </li>
  )
}

function TreeQuery({
  query,
  patientSlug,
  captureSlug,
  nested,
}: {
  query: ReturnType<typeof useNoahActionTree>
  patientSlug: string
  captureSlug: string
  nested: boolean
}) {
  if (query.isLoading) {
    const loading = <p className="text-muted-foreground text-sm">Loading…</p>
    return nested ? (
      <div className="border-border ml-2.5 mt-1.5 border-l pl-3">{loading}</div>
    ) : (
      <li className="pl-6">{loading}</li>
    )
  }
  if (query.isError) {
    const error = <p className="text-sm">This part of the record could not be loaded.</p>
    return nested ? (
      <div className="border-border ml-2.5 mt-1.5 border-l pl-3">{error}</div>
    ) : (
      <li className="pl-6">{error}</li>
    )
  }
  const items = (
    <>
      {query.data?.nodes.map((node, index) => (
        <TreeNode
          key={`${node.cursor ?? node.recordedName ?? node.label}-${index}`}
          patientSlug={patientSlug}
          captureSlug={captureSlug}
          node={node}
        />
      ))}
      {query.data?.continuationCursor != null ? (
        <NextPage
          patientSlug={patientSlug}
          captureSlug={captureSlug}
          cursor={query.data.continuationCursor}
        />
      ) : null}
      {query.data?.cutoff != null && query.data.continuationCursor == null ? (
        <li className="text-muted-foreground pl-6 text-xs">
          {CUTOFF_TEXT[query.data.cutoff.reason]}
        </li>
      ) : null}
    </>
  )
  if (!nested) return items
  if (query.data == null) return null
  return <ul className="border-border ml-2.5 mt-1.5 space-y-1.5 border-l pl-3">{items}</ul>
}

function NextPage({
  patientSlug,
  captureSlug,
  cursor,
}: {
  patientSlug: string
  captureSlug: string
  cursor: string
}) {
  const [open, setOpen] = useState(false)
  const query = useNoahActionTree(patientSlug, captureSlug, cursor, open)
  if (!open) {
    return (
      <li className="pl-6">
        <button
          type="button"
          className="text-primary text-xs hover:underline"
          onClick={() => setOpen(true)}
        >
          Show more
        </button>
      </li>
    )
  }
  return (
    <TreeQuery query={query} patientSlug={patientSlug} captureSlug={captureSlug} nested={false} />
  )
}
