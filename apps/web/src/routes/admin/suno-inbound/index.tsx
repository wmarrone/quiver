import { useMemo, useState } from 'react'
import { ApiError } from '@quiver/api-client'
import {
  nightKeyFromDeliveryId,
  type CdrInboundDropRow,
  type CdrInboundInboxObject,
} from '@quiver/types'
import { useSunoInboundDropsQuery, useSunoInboundInboxQuery } from '@/hooks/useSunoInboundDrops'
import { SageExportSection } from './SageExportSection'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'

const KIND_LABEL: Record<string, string> = {
  patient: 'Patient',
  appointment: 'Appointment',
  sale: 'Sale',
  line_item: 'Line item',
  payment: 'Payment',
  refund: 'Refund',
  adjustment: 'Adjustment',
  hearing_aid: 'Hearing aid',
  unknown: 'Unknown',
}

function nightKeyForDrop(drop: CdrInboundDropRow): string {
  if (drop.deliveryId != null) {
    return nightKeyFromDeliveryId(drop.deliveryId) ?? drop.receivedAt.slice(0, 10)
  }
  return drop.receivedAt.slice(0, 10)
}

function filenameOf(key: string): string {
  return key.split('/').pop() ?? key
}

function statusVariant(status: string): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (status === 'failed') return 'destructive'
  if (status === 'parked') return 'secondary'
  return 'outline'
}

export type InboxPresence = 'in_inbox' | 'archived' | 'unknown'

export function isDropInInbox(
  drop: Pick<CdrInboundDropRow, 'sourceKey' | 'sourceVersionId'>,
  objects: readonly CdrInboundInboxObject[],
): boolean {
  return objects.some((obj) => {
    if (obj.key !== drop.sourceKey) return false
    if (obj.versionId == null || obj.versionId.length === 0) return true
    return obj.versionId === drop.sourceVersionId
  })
}

/** Only in-inbox / archived when List succeeded. Loading, error, and unconfigured stay unknown. */
export function inboxPresenceForDrop(
  drop: Pick<CdrInboundDropRow, 'sourceKey' | 'sourceVersionId'>,
  inbox: { configured?: boolean; objects?: readonly CdrInboundInboxObject[] } | undefined,
): InboxPresence {
  if (inbox?.configured !== true) return 'unknown'
  return isDropInInbox(drop, inbox.objects ?? []) ? 'in_inbox' : 'archived'
}

export default function AdminSunoInboundRoute() {
  const { data, isLoading, error } = useSunoInboundDropsQuery()
  const inbox = useSunoInboundInboxQuery()
  const [openSlug, setOpenSlug] = useState<string | null>(null)

  const nights = useMemo(() => {
    const drops = data?.drops ?? []
    const byNight = new Map<string, CdrInboundDropRow[]>()
    for (const drop of drops) {
      const night = nightKeyForDrop(drop)
      const list = byNight.get(night) ?? []
      list.push(drop)
      byNight.set(night, list)
    }
    return [...byNight.entries()].sort(([a], [b]) => b.localeCompare(a))
  }, [data])

  return (
    <div className="flex w-full flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Suno inbound</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Nightly CSVs Suno uploaded, and the practice files we wrote (last 90 days). This is a
          split log — nothing is imported into CDR from these files yet.
        </p>
      </div>

      <InboxSection inbox={inbox} />

      {isLoading && <p className="text-muted-foreground text-sm">Loading split log…</p>}
      {error != null && (
        <p className="text-destructive text-sm">
          {error instanceof ApiError && error.status === 403
            ? 'Operator access required.'
            : 'Unable to load inbound drops.'}
        </p>
      )}

      {data != null && data.missingTypeWarnings.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold tracking-tight">Missing nightly drop</h2>
          <ul className="text-sm space-y-1">
            {data.missingTypeWarnings.map((w) => (
              <li key={w.nightKey}>
                {w.noDrop
                  ? `Night ${w.nightKey}: no nightly drop after the grace window. Did Suno’s job run?`
                  : `Night ${w.nightKey}: missing ${w.missingKinds
                      .map((k) => KIND_LABEL[k] ?? k)
                      .join(', ')}.`}
              </li>
            ))}
          </ul>
        </section>
      )}

      {data != null && nights.length === 0 && (
        <p className="text-muted-foreground text-sm">
          No inbound CSVs have been split in the last 90 days.
        </p>
      )}

      {nights.map(([nightKey, drops]) => (
        <section key={nightKey} className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">Night {nightKey}</h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>File</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead>Version</TableHead>
                <TableHead className="text-right">Bytes</TableHead>
                <TableHead className="text-right">Rows</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Inbox</TableHead>
                <TableHead>Received</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {drops.map((drop) => {
                const open = openSlug === drop.slug
                return (
                  <DropRows
                    key={drop.slug}
                    drop={drop}
                    inboxPresence={inboxPresenceForDrop(drop, inbox.data)}
                    open={open}
                    onToggle={() => setOpenSlug(open ? null : drop.slug)}
                  />
                )
              })}
            </TableBody>
          </Table>
        </section>
      ))}

      <SageExportSection />
    </div>
  )
}

function InboxSection({
  inbox,
}: {
  inbox: ReturnType<typeof useSunoInboundInboxQuery>
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold tracking-tight">Inbox</h2>
      <p className="text-muted-foreground text-sm">
        Current objects under <span className="font-mono">partners/suno/inbound/</span>. Failed,
        parked, and incomplete files stay here until they succeed. An empty inbox after a good
        night is expected — those objects were archived.
      </p>
      {inbox.isLoading && <p className="text-muted-foreground text-sm">Loading inbox…</p>}
      {inbox.error != null && (
        <p className="text-destructive text-sm">
          {inbox.error instanceof ApiError && inbox.error.status === 403
            ? 'Operator access required.'
            : 'Unable to load the live inbox. The split log below is still available.'}
        </p>
      )}
      {inbox.data != null && !inbox.data.configured && (
        <p className="text-muted-foreground text-sm">
          File relay is not configured on this API. Set FILE_RELAY_BUCKET (and FILE_RELAY_ROOT when
          using the local filesystem backend).
        </p>
      )}
      {inbox.data != null && inbox.data.configured && inbox.data.objects.length === 0 && (
        <p className="text-muted-foreground text-sm">
          Inbox is clear — ok objects have been archived.
        </p>
      )}
      {inbox.data != null && inbox.data.truncated && (
        <p className="text-destructive text-sm">
          Inbox listing truncated at {inbox.data.objects.length} of {inbox.data.listedCount}{' '}
          current objects.
        </p>
      )}
      {inbox.data != null && inbox.data.objects.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Key</TableHead>
              <TableHead>Version</TableHead>
              <TableHead className="text-right">Bytes</TableHead>
              <TableHead>Last modified</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {inbox.data.objects.map((obj) => (
              <TableRow key={`${obj.key}:${obj.versionId ?? ''}`}>
                <TableCell className="font-mono text-xs">{obj.key}</TableCell>
                <TableCell className="font-mono text-xs">{obj.versionId ?? '—'}</TableCell>
                <TableCell className="text-right">{obj.size.toLocaleString()}</TableCell>
                <TableCell className="text-muted-foreground text-xs">{obj.lastModified}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  )
}

function DropRows({
  drop,
  inboxPresence,
  open,
  onToggle,
}: {
  drop: CdrInboundDropRow
  inboxPresence: InboxPresence
  open: boolean
  onToggle: () => void
}) {
  const assigned = drop.files.reduce((n, f) => n + f.rowCount, 0)
  return (
    <>
      <TableRow
        className="cursor-pointer"
        data-drop-slug={drop.slug}
        tabIndex={0}
        aria-expanded={open}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onToggle()
          }
        }}
      >
        <TableCell className="font-medium">{filenameOf(drop.sourceKey)}</TableCell>
        <TableCell>{KIND_LABEL[drop.kind] ?? drop.kind}</TableCell>
        <TableCell className="font-mono text-xs">{drop.sourceVersionId}</TableCell>
        <TableCell className="text-right">{drop.objectBytes.toLocaleString()}</TableCell>
        <TableCell className="text-right">{drop.rowCount.toLocaleString()}</TableCell>
        <TableCell>
          <Badge variant={statusVariant(drop.status)}>{drop.status}</Badge>
          {drop.failureReason != null ? (
            <span className="text-destructive ml-2 text-xs">
              {drop.failureReason === 'incomplete'
                ? 'incomplete — retries every 15 minutes'
                : drop.failureReason.replace(/_/g, ' ')}
            </span>
          ) : null}
          {drop.countMismatch ? (
            <span className="text-destructive ml-2 text-xs">count mismatch</span>
          ) : null}
        </TableCell>
        <TableCell>
          {inboxPresence === 'in_inbox' ? (
            <Badge variant="secondary">in inbox</Badge>
          ) : inboxPresence === 'archived' ? (
            <span className="text-muted-foreground text-xs">archived</span>
          ) : (
            <span className="text-muted-foreground text-xs">—</span>
          )}
        </TableCell>
        <TableCell className="text-muted-foreground text-xs">
          {new Date(drop.receivedAt).toISOString()}
        </TableCell>
      </TableRow>
      {open && (
        <TableRow>
          <TableCell colSpan={8} className="bg-muted/40">
            {drop.status === 'parked' ? (
              <p className="text-muted-foreground text-sm">
                Parked hearing-aid report — no practice files written. Rows: {drop.rowCount}.
              </p>
            ) : drop.files.length === 0 ? (
              <p className="text-muted-foreground text-sm">No practice files were written.</p>
            ) : (
              <div className="space-y-2">
                <p className="text-muted-foreground text-xs">
                  Inbound {drop.rowCount.toLocaleString()} = practice files {assigned.toLocaleString()}{' '}
                  + unassigned {drop.rowsUnassigned.toLocaleString()}
                  {drop.rowsMalformed > 0 ? ` + malformed ${drop.rowsMalformed.toLocaleString()}` : ''}
                  {drop.countMismatch ? ' — mismatch' : ''}
                </p>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Practice id</TableHead>
                      <TableHead>Org</TableHead>
                      <TableHead>Path</TableHead>
                      <TableHead className="text-right">Rows</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {drop.files.map((file) => (
                      <TableRow key={file.slug} data-file-slug={file.slug}>
                        <TableCell className="font-mono text-xs">{file.sunoPracticeId}</TableCell>
                        <TableCell>
                          {file.orgName != null
                            ? file.orgName
                            : 'Unbound'}
                        </TableCell>
                        <TableCell className="font-mono text-xs">{file.splitS3Key}</TableCell>
                        <TableCell className="text-right">{file.rowCount.toLocaleString()}</TableCell>
                        <TableCell>
                          <Badge variant={statusVariant(file.status)}>{file.status}</Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </TableCell>
        </TableRow>
      )}
    </>
  )
}
