import { Link } from 'react-router-dom'
import { Megaphone } from 'lucide-react'
import { Button } from '@quiver/core-ui/components/ui/button'
import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { useMarketingSupportLists } from '@/hooks/useMarketingSupportLists'
import { formatDate } from '@/lib/format'

export default function MarketingSupportListsRoute() {
  const listQuery = useMarketingSupportLists()

  if (listQuery.isError) {
    return (
      <QueryError
        message="Could not load support lists."
        onRetry={() => void listQuery.refetch()}
      />
    )
  }

  const items = listQuery.data?.items ?? []

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Support lists</h1>
          <p className="text-muted-foreground text-sm">
            Build cohorts from harvested clinical data. Preview matches, then export a CSV.
          </p>
        </div>
        <Button asChild>
          <Link to="/marketing/lists/new">New list</Link>
        </Button>
      </div>

      {listQuery.isLoading ? (
        <p className="text-muted-foreground text-sm">Loading lists…</p>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Megaphone}
          title="No support lists yet"
          description="Create a list, set criteria, preview matches, and download a CSV. Webhook send is not available in this increment."
        />
      ) : (
        <ul className="divide-y rounded-md border">
          {items.map((row) => (
            <li key={row.slug} className="flex items-center justify-between gap-3 px-4 py-3">
              <div>
                <Link to={`/marketing/lists/${row.slug}`} className="font-medium hover:underline">
                  {row.name}
                </Link>
                <p className="text-muted-foreground text-xs">
                  {row.status} · {row.memberCount} members · {row.activatedCount} activated
                  {row.lastRunAt != null ? ` · last run ${formatDate(row.lastRunAt)}` : ''}
                </p>
              </div>
              <Button variant="outline" size="sm" asChild>
                <Link to={`/marketing/lists/${row.slug}`}>Open</Link>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
