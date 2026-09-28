import { useMemo, useState } from 'react'
import { ApiError } from '@quiver/api-client'
import type { OrgListResponse } from '@quiver/types'
import { useApiClient } from '@/providers/ApiClientProvider'
import {
  useReplaceSageExportAllowlistMutation,
  useSageExportAllowlistQuery,
  useSageExportPublishesQuery,
} from '@/hooks/useSunoInboundDrops'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { useQuery } from '@tanstack/react-query'

export function SageExportSection() {
  const allowlist = useSageExportAllowlistQuery()
  const publishes = useSageExportPublishesQuery()
  const replace = useReplaceSageExportAllowlistMutation()
  const client = useApiClient()
  const orgsQuery = useQuery({
    queryKey: ['admin', 'orgs'],
    queryFn: () => client.orgs.list(),
  })
  const [draft, setDraft] = useState('')
  const [hint, setHint] = useState<string | null>(null)

  const listedSlugs = useMemo(
    () => new Set((allowlist.data?.entries ?? []).map((e) => e.orgSlug)),
    [allowlist.data],
  )
  const matches = useMemo(() => {
    const q = draft.trim().toLowerCase()
    if (q.length === 0) return []
    return (orgsQuery.data ?? [])
      .filter((o) => !listedSlugs.has(o.slug))
      .filter((o) => o.slug.toLowerCase().includes(q) || o.name.toLowerCase().includes(q))
      .slice(0, 8)
  }, [draft, listedSlugs, orgsQuery.data])

  async function addSlug(org: Pick<OrgListResponse, 'slug'>) {
    setHint(null)
    const next = [...listedSlugs, org.slug]
    try {
      await replace.mutateAsync({ orgSlugs: next })
      setDraft('')
    } catch (err) {
      setHint(err instanceof ApiError ? err.message : 'Unable to update the Sage allowlist.')
    }
  }

  async function removeSlug(orgSlug: string) {
    setHint(null)
    const next = [...listedSlugs].filter((s) => s !== orgSlug)
    try {
      await replace.mutateAsync({ orgSlugs: next })
    } catch (err) {
      setHint(err instanceof ApiError ? err.message : 'Unable to update the Sage allowlist.')
    }
  }

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold tracking-tight">Sage export</h2>
      <p className="text-muted-foreground text-sm">
        Only listed org slugs are concatenated into{' '}
        <span className="font-mono">partners/sage/outbound/input/</span>. An empty list publishes
        nothing. Membership is this list, not the org graph. Pickup is a set per night — Sage may
        see <span className="font-mono">sale_report</span> before{' '}
        <span className="font-mono">line_item_report</span> lands.
      </p>

      {allowlist.isLoading && (
        <p className="text-muted-foreground text-sm">Loading Sage allowlist…</p>
      )}
      {allowlist.error != null && (
        <p className="text-destructive text-sm">
          {allowlist.error instanceof ApiError && allowlist.error.status === 403
            ? 'Operator access required.'
            : 'Unable to load the Sage allowlist.'}
        </p>
      )}

      {allowlist.data != null && (
        <>
          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="sage-org-slug">
              Add by org slug
            </label>
            <div className="flex max-w-lg gap-2">
              <input
                id="sage-org-slug"
                className="border-input bg-background ring-offset-background placeholder:text-muted-foreground focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 text-sm focus-visible:outline-none focus-visible:ring-2"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Type a slug or name"
                autoComplete="off"
              />
              <Button
                type="button"
                variant="outline"
                disabled={replace.isPending || draft.trim().length === 0}
                onClick={() => {
                  const exact = (orgsQuery.data ?? []).find((o) => o.slug === draft.trim())
                  if (exact == null) {
                    setHint(
                      'No org matches that slug. Pick from the list — do not guess from the graph.',
                    )
                    return
                  }
                  void addSlug(exact)
                }}
              >
                Add
              </Button>
            </div>
            {matches.length > 0 && (
              <ul className="border-border max-w-lg rounded-md border text-sm">
                {matches.map((org) => (
                  <li key={org.slug}>
                    <button
                      type="button"
                      className="hover:bg-muted w-full px-3 py-1.5 text-left"
                      onClick={() => void addSlug(org)}
                    >
                      <span className="font-mono">{org.slug}</span>
                      <span className="text-muted-foreground"> — {org.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {hint != null && <p className="text-destructive text-sm">{hint}</p>}
          </div>

          {allowlist.data.entries.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              Allowlist is empty — the publisher will write no outbound objects.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Org slug</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Practice id</TableHead>
                  <TableHead>Publishable</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {allowlist.data.entries.map((entry) => (
                  <TableRow key={entry.orgSlug}>
                    <TableCell className="font-mono text-xs">{entry.orgSlug}</TableCell>
                    <TableCell>{entry.orgName}</TableCell>
                    <TableCell className="font-mono text-xs">
                      {entry.ehrPracticeId ?? '—'}
                    </TableCell>
                    <TableCell>
                      {entry.publishable ? (
                        <Badge variant="outline">yes</Badge>
                      ) : (
                        <Badge variant="destructive">skipped</Badge>
                      )}
                      {!entry.publishable && (
                        <p className="text-destructive mt-1 text-xs">
                          Missing Suno practice id, unclaimed, or the practice id is claimed by more
                          than one org. Listed but skipped at publish.
                        </p>
                      )}
                    </TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={replace.isPending}
                        onClick={() => void removeSlug(entry.orgSlug)}
                      >
                        Remove
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </>
      )}

      <div className="space-y-2">
        <h3 className="text-base font-semibold tracking-tight">Last publishes</h3>
        {publishes.isLoading && (
          <p className="text-muted-foreground text-sm">Loading publish log…</p>
        )}
        {publishes.error != null && (
          <p className="text-destructive text-sm">Unable to load the Sage publish log.</p>
        )}
        {publishes.data != null && publishes.data.publishes.length === 0 && (
          <p className="text-muted-foreground text-sm">No Sage publishes yet.</p>
        )}
        {publishes.data != null && publishes.data.publishes.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Night</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead>Outbound key</TableHead>
                <TableHead className="text-right">Rows</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Published</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {publishes.data.publishes.map((row) => (
                <TableRow key={row.slug}>
                  <TableCell className="font-mono text-xs">{row.nightKey}</TableCell>
                  <TableCell>{row.kind}</TableCell>
                  <TableCell className="font-mono text-xs">{row.outboundKey}</TableCell>
                  <TableCell className="text-right">{row.rowCount.toLocaleString()}</TableCell>
                  <TableCell>
                    <Badge variant={row.status === 'failed' ? 'destructive' : 'outline'}>
                      {row.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground text-xs">{row.publishedAt}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </section>
  )
}
