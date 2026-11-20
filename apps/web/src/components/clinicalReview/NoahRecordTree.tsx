import { useNoahActionTree } from '@/hooks/useNoahClinicalReview'
import type { NoahClinicalReviewAction, NoahRecordTreeNode } from '@quiver/types'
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
    <div>
      {action.parseRejections?.map((rejection, index) => (
        <p
          key={`${rejection.reason}-${rejection.byteSize}-${index}`}
          className="text-muted-foreground mt-2 text-sm"
        >
          Parse rejected: {rejection.reason} ({rejection.byteSize} bytes).
        </p>
      ))}
      {action.stubReason === 'private' ? <p className="mt-2 text-sm">Encrypted</p> : null}
      {action.presentation === 'stub' && action.stubReason !== 'private' ? (
        <p className="text-muted-foreground mt-2 text-sm">Not displayed.</p>
      ) : null}
      {action.expandable === true ? (
        <StubExpand patientSlug={patientSlug} captureSlug={action.captureSlug} />
      ) : null}
      {action.outline?.map((node, index) => (
        <TreeNode
          key={`${node.cursor ?? node.label}-${index}`}
          patientSlug={patientSlug}
          captureSlug={action.captureSlug}
          node={node}
        />
      ))}
    </div>
  )
}

function StubExpand({ patientSlug, captureSlug }: { patientSlug: string; captureSlug: string }) {
  const [open, setOpen] = useState(false)
  const query = useNoahActionTree(patientSlug, captureSlug, undefined, open)
  return (
    <div className="mt-2">
      {open ? null : (
        <button
          type="button"
          className="text-primary text-sm hover:underline"
          onClick={() => setOpen(true)}
        >
          Expand
        </button>
      )}
      <TreeQuery query={query} patientSlug={patientSlug} captureSlug={captureSlug} />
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
  const [open, setOpen] = useState(false)
  const query = useNoahActionTree(
    patientSlug,
    captureSlug,
    node.cursor,
    open && node.expandable === true && node.cursor != null,
  )
  if (node.encrypted === true) {
    return <p className="mt-2 text-sm">Encrypted</p>
  }
  return (
    <div className="mt-2">
      <p className="text-sm">
        {node.unparsed === true ? <span>Unparsed </span> : null}
        {node.unknown === true ? <span>Unknown </span> : null}
        <span>
          {node.unknown === true || node.unparsed === true ? node.recordedName : node.label}
        </span>
      </p>
      {node.value != null ? <p className="text-sm">{String(node.value)}</p> : null}
      {node.unit?.kind === 'missing' ? (
        <p className="text-muted-foreground text-xs">Unit missing</p>
      ) : null}
      {node.unit?.kind === 'recorded' ? (
        <p className="text-muted-foreground text-xs">{node.unit.text}</p>
      ) : null}
      {node.unit?.kind === 'unrecognized' ? (
        <p className="text-muted-foreground text-xs">{node.unit.text} Unit unrecognized</p>
      ) : null}
      {node.expandable === true && node.cursor != null && !open ? (
        <button
          type="button"
          className="text-primary text-sm hover:underline"
          onClick={() => setOpen(true)}
        >
          Expand
        </button>
      ) : null}
      {node.cutoff != null && node.expandable !== true ? (
        <p className="text-muted-foreground text-xs">{CUTOFF_TEXT[node.cutoff.reason]}</p>
      ) : null}
      <TreeQuery query={query} patientSlug={patientSlug} captureSlug={captureSlug} />
    </div>
  )
}

function TreeQuery({
  query,
  patientSlug,
  captureSlug,
}: {
  query: ReturnType<typeof useNoahActionTree>
  patientSlug: string
  captureSlug: string
}) {
  if (query.isLoading) return <p className="text-muted-foreground text-sm">Loading…</p>
  if (query.isError) return <p className="text-sm">This part of the record could not be loaded.</p>
  return (
    <div>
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
        <p className="text-muted-foreground text-xs">{CUTOFF_TEXT[query.data.cutoff.reason]}</p>
      ) : null}
    </div>
  )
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
  return (
    <div>
      {open ? null : (
        <button
          type="button"
          className="text-primary text-sm hover:underline"
          onClick={() => setOpen(true)}
        >
          Show more
        </button>
      )}
      <TreeQuery query={query} patientSlug={patientSlug} captureSlug={captureSlug} />
    </div>
  )
}
