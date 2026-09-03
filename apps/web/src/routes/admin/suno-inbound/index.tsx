import { useMemo, useState } from 'react'
import { ApiError } from '@quiver/api-client'
import { nightKeyFromDeliveryId, type CdrInboundDropRow } from '@quiver/types'
import { useSunoInboundDropsQuery } from '@/hooks/useSunoInboundDrops'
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

export default function AdminSunoInboundRoute() {
  const { data, isLoading, error } = useSunoInboundDropsQuery()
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
          Nightly CSVs Suno uploaded, and the practice files we wrote (last 32 days). This is a
          split log — nothing is imported into CDR from these files yet.
        </p>
      </div>

      {isLoading && <p className="text-muted-foreground text-sm">Loading…</p>}
      {error != null && (
        <p className="text-destructive text-sm">
          {error instanceof ApiError && error.status === 403
            ? 'Operator access required.'
            : 'Unable to load inbound drops.'}
        </p>
      )}

      {data != null && data.missingTypeWarnings.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold tracking-tight">Missing report types</h2>
          <ul className="text-sm space-y-1">
            {data.missingTypeWarnings.map((w) => (
              <li key={w.nightKey}>
                {w.noDrop
                  ? `Night ${w.nightKey}: no nightly drop after the grace window.`
                  : `Night ${w.nightKey}: missing ${w.missingKinds.map((k) => KIND_LABEL[k] ?? k).join(', ')}.`}
              </li>
            ))}
          </ul>
        </section>
      )}

      {data != null && nights.length === 0 && (
        <p className="text-muted-foreground text-sm">
          No inbound CSVs have been split in the last 32 days.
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
                    open={open}
                    onToggle={() => setOpenSlug(open ? null : drop.slug)}
                  />
                )
              })}
            </TableBody>
          </Table>
        </section>
      ))}
    </div>
  )
}

function DropRows({
  drop,
  open,
  onToggle,
}: {
  drop: CdrInboundDropRow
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
        <TableCell className="text-muted-foreground text-xs">
          {new Date(drop.receivedAt).toISOString()}
        </TableCell>
      </TableRow>
      {open && (
        <TableRow>
          <TableCell colSpan={7} className="bg-muted/40">
            {drop.kind === 'hearing_aid' || drop.status === 'parked' ? (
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
