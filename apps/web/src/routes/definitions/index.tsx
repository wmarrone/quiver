import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { useDefinitions } from '@/hooks/useDefinitions'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import type { DefinitionKind, DefinitionListItem, DefinitionSurface } from '@quiver/types'
import { BookOpen } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

const GROUPS: { kind: DefinitionKind; title: string }[] = [
  { kind: 'kpi', title: 'KPIs' },
  { kind: 'datapoint', title: 'Datapoints' },
  { kind: 'rule', title: 'Rules' },
]

const SURFACES: { value: 'all' | DefinitionSurface; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'vcp', label: 'VCP' },
  { value: 'financial', label: 'Financial' },
]

function matches(
  item: DefinitionListItem,
  surface: 'all' | DefinitionSurface,
  query: string,
): boolean {
  if (surface !== 'all' && !item.surfaces.includes(surface)) return false
  if (query.length === 0) return true
  return (
    item.label.toLowerCase().includes(query) ||
    item.id.toLowerCase().includes(query) ||
    item.plainLanguage.toLowerCase().includes(query)
  )
}

export default function DefinitionsRoute() {
  const listQuery = useDefinitions()
  const location = useLocation()
  const [search, setSearch] = useState('')
  const [surface, setSurface] = useState<'all' | DefinitionSurface>('all')
  const pendingScrollId = useRef<string | null>(null)

  useEffect(() => {
    if (location.hash.length <= 1) {
      pendingScrollId.current = null
      return
    }
    let id: string
    try {
      id = decodeURIComponent(location.hash.slice(1))
    } catch {
      pendingScrollId.current = null
      return
    }
    pendingScrollId.current = id
    setSearch('')
    setSurface('all')
  }, [location.hash, location.key])

  useEffect(() => {
    const id = pendingScrollId.current
    if (id == null || listQuery.data == null) return
    if (search !== '' || surface !== 'all') return
    const target = document.getElementById(id)
    if (target == null) return
    pendingScrollId.current = null
    target.scrollIntoView()
  }, [listQuery.data, location.hash, location.key, search, surface])

  const items = useMemo(() => listQuery.data?.items ?? [], [listQuery.data])
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])
  const query = search.trim().toLowerCase()
  const visible = items.filter((item) => matches(item, surface, query))

  if (listQuery.isError) {
    return (
      <QueryError message="Could not load definitions." onRetry={() => void listQuery.refetch()} />
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Metric definitions</h1>
        <p className="text-muted-foreground text-sm">
          KPIs, datapoints, and rules shared by the planner and the financial dashboards.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted-foreground">Search definitions</span>
          <Input value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <div className="flex gap-2" role="group" aria-label="Surface">
          {SURFACES.map((option) => (
            <Button
              key={option.value}
              type="button"
              size="sm"
              variant={surface === option.value ? 'default' : 'outline'}
              aria-pressed={surface === option.value}
              onClick={() => setSurface(option.value)}
            >
              {option.label}
            </Button>
          ))}
        </div>
      </div>
      {listQuery.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="No definitions match"
          description="Try a different search or surface."
        />
      ) : (
        GROUPS.map((group) => {
          const rows = visible.filter((item) => item.kind === group.kind)
          if (rows.length === 0) return null
          return (
            <section key={group.kind} className="flex flex-col gap-3">
              <h2 className="text-lg font-semibold">
                {group.title} ({rows.length})
              </h2>
              {rows.map((item) => (
                <article
                  key={item.id}
                  id={item.id}
                  className="flex scroll-mt-4 flex-col gap-2 rounded-md border p-4"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium">{item.label}</h3>
                    <code className="text-muted-foreground text-xs">{item.id}</code>
                    {item.reviewStatus === 'provisional-pending-sme' ? (
                      <Badge variant="secondary">Provisional</Badge>
                    ) : null}
                  </div>
                  <p className="text-sm leading-relaxed">{item.plainLanguage}</p>
                  <p className="text-muted-foreground text-xs">
                    Unit: {item.unit}. Grain: {item.grain}. Bucket date: {item.bucketDate}.
                    Completion clock: {item.completionClock}.
                    {item.axis !== 'none' ? ` Channel: ${item.axis}.` : ''}
                  </p>
                  {item.inputs.length > 0 ? (
                    <p className="text-xs">
                      Inputs:{' '}
                      {item.inputs.map((inputId, index) => (
                        <span key={inputId}>
                          {index > 0 ? ', ' : ''}
                          <Link
                            to={{ pathname: location.pathname, hash: `#${inputId}` }}
                            className="underline"
                          >
                            {byId.get(inputId)?.label ?? inputId}
                          </Link>
                        </span>
                      ))}
                    </p>
                  ) : null}
                </article>
              ))}
            </section>
          )
        })
      )}
    </div>
  )
}
