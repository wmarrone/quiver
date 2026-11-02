import { Link } from 'react-router-dom'
import { Megaphone } from 'lucide-react'
import { Button } from '@quiver/core-ui/components/ui/button'
import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { useMarketingSupportLists } from '@/hooks/useMarketingSupportLists'
import { MarketingSupportListRow } from './MarketingSupportListRow'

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
            Build cohorts from harvested clinical data. Preview matches, then export or hand off.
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
          description="Create a list, set criteria, preview matches, and download a CSV or send a webhook."
        />
      ) : (
        <ul className="divide-y rounded-md border">
          {items.map((row) => (
            <MarketingSupportListRow key={row.slug} row={row} />
          ))}
        </ul>
      )}
    </div>
  )
}
