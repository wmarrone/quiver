import { ApiError } from '@quiver/api-client'
import type { useSunoInboundInboxQuery } from '@/hooks/useSunoInboundDrops'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'

export function InboxSection({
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
