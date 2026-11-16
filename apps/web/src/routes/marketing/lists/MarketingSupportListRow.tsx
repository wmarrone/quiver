import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import type { MarketingSupportListSummary } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  useDuplicateMarketingSupportList,
  usePauseMarketingSupportList,
  useRunSavedMarketingSupportList,
} from '@/hooks/useMarketingSupportLists'
import { formatDate } from '@/lib/format'

function startRowAction(pending: boolean, work: () => Promise<unknown>, success: string): void {
  if (pending) return
  void work()
    .then(() => toast.success(success))
    .catch((e: Error) => toast.error(e.message))
}

function rowDetails(row: MarketingSupportListSummary): string {
  const last = row.lastRunAt != null ? ` · last run ${formatDate(row.lastRunAt)}` : ''
  const webhook = row.webhookConfigured ? ' · webhook' : ''
  const invites =
    row.openDownloadGrantCount > 0 ? ` · ${row.openDownloadGrantCount} open invites` : ''
  return `${row.status} · ${row.memberCount} members · ${row.hitCount} hits · ${row.activatedCount} activated${last}${webhook}${invites}`
}

export function MarketingSupportListRow({ row }: { row: MarketingSupportListSummary }) {
  const duplicate = useDuplicateMarketingSupportList()
  const pause = usePauseMarketingSupportList()
  const run = useRunSavedMarketingSupportList()

  return (
    <li className="flex items-center justify-between gap-3 px-4 py-3">
      <div>
        <Link to={`/marketing/lists/${row.slug}`} className="font-medium hover:underline">
          {row.name}
        </Link>
        <p className="text-muted-foreground text-xs">{rowDetails(row)}</p>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" asChild>
          <Link to={`/marketing/lists/${row.slug}`}>Open</Link>
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={row.status !== 'active' || run.isPending}
          onClick={() =>
            startRowAction(run.isPending, () => run.mutateAsync(row.slug), 'Run finished')
          }
        >
          Run now
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={row.status === 'paused' || pause.isPending}
          onClick={() =>
            startRowAction(pause.isPending, () => pause.mutateAsync(row.slug), 'Paused')
          }
        >
          Pause
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={duplicate.isPending}
          onClick={() =>
            startRowAction(
              duplicate.isPending,
              () => duplicate.mutateAsync(row.slug),
              'Duplicated as a draft',
            )
          }
        >
          Duplicate
        </Button>
      </div>
    </li>
  )
}
