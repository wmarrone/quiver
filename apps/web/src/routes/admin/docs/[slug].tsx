import { lazy, Suspense, useMemo } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useOperatorDoc, useOperatorDocsList } from '@/hooks/useOperatorDocs'
import { mapDocLinkToRoute } from './mapDocLinkToRoute'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { cn } from '@quiver/core-ui/lib/utils'

const MarkdownView = lazy(() =>
  import('@quiver/core-ui/components/markdown').then((m) => ({ default: m.MarkdownView })),
)

export default function AdminDocDetailRoute() {
  const { slug = '' } = useParams<{ slug: string }>()
  const doc = useOperatorDoc(slug)
  const list = useOperatorDocsList()

  const knownSlugs = useMemo(
    () => new Set((list.data?.items ?? []).map((i) => i.slug)),
    [list.data?.items],
  )

  const resolveHref = useMemo(
    () => (href: string) => mapDocLinkToRoute(href, knownSlugs),
    [knownSlugs],
  )

  const sidebarItems = list.data?.items ?? []
  const groupLabels = new Map((list.data?.groups ?? []).map((g) => [g.key, g.label]))

  // Outer wrapper absorbs AppShell's `[&>*]:flex-col` on the outlet child so our
  // inner row/grid is not forced into a column (which stacked nav above the doc).
  return (
    <div className="w-full">
      <div className="grid w-full gap-6 md:grid-cols-[16rem_minmax(0,1fr)] md:items-start">
        <aside className="border-border bg-card shrink-0 rounded-lg border p-4 md:sticky md:top-4 md:self-start">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Docs</h2>
            <Button variant="link" className="h-auto p-0 text-xs" asChild>
              <Link to="/admin/docs">All</Link>
            </Button>
          </div>
          {list.isLoading && <Skeleton className="h-40 w-full" />}
          <nav className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto text-sm">
            {(list.data?.groups ?? []).map((group) => {
              const items = sidebarItems.filter((i) => i.group === group.key)
              if (items.length === 0) return null
              return (
                <div key={group.key}>
                  <p className="text-muted-foreground mb-1 text-xs font-medium uppercase tracking-wide">
                    {groupLabels.get(group.key) ?? group.label}
                  </p>
                  <ul className="space-y-1">
                    {items.map((item) => (
                      <li key={item.slug}>
                        <Link
                          to={`/admin/docs/${item.slug}`}
                          className={cn(
                            'hover:bg-muted block rounded-md px-2 py-1.5',
                            item.slug === slug && 'bg-muted font-medium',
                          )}
                        >
                          {item.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })}
          </nav>
        </aside>

        <div className="min-w-0">
          {doc.isLoading && (
            <div className="space-y-4">
              <Skeleton className="h-10 w-2/3" />
              <Skeleton className="h-64 w-full" />
            </div>
          )}
          {doc.isError && (
            <div className="space-y-2 py-8">
              <h1 className="text-xl font-semibold">Documentation not found</h1>
              <p className="text-muted-foreground text-sm">
                This doc is not in the operator allowlist, or operator access is required.
              </p>
              <Button variant="outline" asChild>
                <Link to="/admin/docs">Back to documentation</Link>
              </Button>
            </div>
          )}
          {doc.data != null && (
            <article>
              <header className="border-border mb-6 border-b pb-4">
                <p className="text-muted-foreground text-xs font-medium uppercase tracking-wide">
                  {groupLabels.get(doc.data.group) ?? doc.data.group}
                </p>
                <h1 className="mt-1 text-3xl font-semibold tracking-tight">{doc.data.title}</h1>
              </header>
              <Suspense fallback={<Skeleton className="h-96 w-full" />}>
                <MarkdownView markdown={doc.data.markdown} resolveHref={resolveHref} />
              </Suspense>
            </article>
          )}
        </div>
      </div>
    </div>
  )
}
