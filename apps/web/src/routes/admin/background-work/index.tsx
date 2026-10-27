import { useApiClient } from '@/providers/ApiClientProvider'
import type { OperatorBackgroundWorkItem } from '@quiver/types'
import { isPracticeOrgTypeCode } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { backgroundWorkKindLabel } from './kindLabel'

const LOG_KEY = ['operator', 'background-work'] as const

function countsText(item: OperatorBackgroundWorkItem): string {
  const counts = item.resultCounts
  if (counts == null) return ''
  if (item.kind === 'vcp.recompute_visit_dates' && typeof counts.visitRowsUpdated === 'number') {
    return `${counts.visitRowsUpdated} visit rows updated`
  }
  if (item.kind === 'vcp.precompute') {
    const parts = [
      typeof counts.hoursCells === 'number' ? `${counts.hoursCells} hours cells` : null,
      typeof counts.cohortMonths === 'number' ? `${counts.cohortMonths} cohort months` : null,
      typeof counts.snapshotCells === 'number' ? `${counts.snapshotCells} snapshot cells` : null,
    ].filter((part): part is string => part != null)
    return parts.join(', ')
  }
  return ''
}

function whenText(item: OperatorBackgroundWorkItem): string {
  const stamp = item.finishedAt ?? item.claimedAt ?? item.availableAt
  const date = new Date(stamp)
  return Number.isNaN(date.getTime()) ? stamp : date.toLocaleString()
}

export default function AdminBackgroundWorkRoute() {
  const client = useApiClient()
  const qc = useQueryClient()
  const [orgSlug, setOrgSlug] = useState('')
  const [receiptSlug, setReceiptSlug] = useState<string | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [confirm, setConfirm] = useState<'locations' | 'org' | null>(null)

  const orgsQuery = useQuery({
    queryKey: ['orgs', 'operator-background-work'],
    queryFn: () => client.orgs.list(),
  })
  const practices = (orgsQuery.data ?? [])
    .filter((org) => org.deactivatedAt == null && isPracticeOrgTypeCode(org.type))
    .sort((a, b) => a.name.localeCompare(b.name))

  const locationsQuery = useQuery({
    queryKey: ['operator', 'background-work', 'locations', orgSlug],
    queryFn: () => client.operatorBackgroundWork.listOperatorPracticeLocations(orgSlug),
    enabled: orgSlug.length > 0,
  })

  const logQuery = useQuery({
    queryKey: LOG_KEY,
    queryFn: () => client.operatorBackgroundWork.listOperatorBackgroundWork(),
  })

  function refreshLog() {
    return qc.invalidateQueries({ queryKey: LOG_KEY })
  }

  const snapshot = useMutation({
    mutationFn: () =>
      client.operatorBackgroundWork.enqueueOperatorPlannerSnapshot(
        receiptSlug == null ? { orgSlug, dryRun: true } : { orgSlug, receiptSlug },
      ),
    onSuccess: async (result) => {
      if ('receiptSlug' in result) {
        setReceiptSlug(result.receiptSlug)
        toast.success('Dry run recorded. Apply it within 24 hours.')
        return
      }
      setReceiptSlug(null)
      toast.success('Planner snapshot queued for the next background pass.')
      await refreshLog()
    },
    onError: () => {
      toast.error(
        receiptSlug == null
          ? 'Could not record the dry run.'
          : 'Could not queue the planner snapshot. Record a new dry run.',
      )
      setReceiptSlug(null)
    },
  })

  const visitDates = useMutation({
    mutationFn: (body: { scope: 'org' } | { scope: 'locations'; locationSlugs: string[] }) =>
      client.operatorBackgroundWork.enqueueOperatorVisitDates({ orgSlug, ...body }),
    onSuccess: async () => {
      toast.success('Visit dates queued for the next background pass.')
      setConfirm(null)
      setSelected([])
      await refreshLog()
    },
    onError: () => {
      toast.error('Could not queue visit dates.')
    },
  })

  function toggleLocation(slug: string, checked: boolean) {
    setSelected((current) =>
      checked ? [...current, slug] : current.filter((item) => item !== slug),
    )
    setConfirm(null)
  }

  const locations = locationsQuery.data?.locations ?? []
  const busy = snapshot.isPending || visitDates.isPending

  return (
    <div className="flex w-full flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Background work</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Queue a planner snapshot or a visit-date recompute for a practice. Work runs on the next
          background pass.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Practice</CardTitle>
          <CardDescription>Both actions apply to the practice you select.</CardDescription>
        </CardHeader>
        <CardContent>
          {orgsQuery.isLoading ? (
            <p className="text-muted-foreground text-sm">Loading practices…</p>
          ) : orgsQuery.isError ? (
            <p className="text-destructive text-sm">Could not load practices.</p>
          ) : (
            <select
              className="border-input bg-background w-full max-w-md rounded-md border px-3 py-2 text-sm"
              value={orgSlug}
              onChange={(event) => {
                setOrgSlug(event.target.value)
                setReceiptSlug(null)
                setSelected([])
                setConfirm(null)
              }}
            >
              <option value="">Select a practice</option>
              {practices.map((org) => (
                <option key={org.slug} value={org.slug}>
                  {org.name}
                </option>
              ))}
            </select>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Rebuild planner snapshot</CardTitle>
          <CardDescription>
            Record a dry run, then apply it. The apply queues a snapshot rebuild for the selected
            practice. It does not recompute visit dates. A dry run lasts 24 hours and works once.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {receiptSlug != null ? (
            <p className="text-muted-foreground text-sm">
              Dry run recorded. Apply it to queue the rebuild.
            </p>
          ) : null}
          <Button
            type="button"
            disabled={orgSlug.length === 0 || busy}
            onClick={() => snapshot.mutate()}
          >
            {receiptSlug == null ? 'Record dry run' : 'Apply planner snapshot'}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recompute visit dates</CardTitle>
          <CardDescription>
            Choose locations, or recompute the whole practice including visits with no location.
            Checking every location does not include those visits.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {orgSlug.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              Select a practice to list its locations.
            </p>
          ) : locationsQuery.isLoading ? (
            <p className="text-muted-foreground text-sm">Loading locations…</p>
          ) : locationsQuery.isError ? (
            <p className="text-destructive text-sm">Could not load locations.</p>
          ) : locations.length === 0 ? (
            <p className="text-muted-foreground text-sm">This practice has no active locations.</p>
          ) : (
            <ul className="space-y-2">
              {locations.map((location) => (
                <li key={location.slug} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={selected.includes(location.slug)}
                    onCheckedChange={(checked) => toggleLocation(location.slug, checked === true)}
                    id={`location-${location.slug}`}
                  />
                  <label htmlFor={`location-${location.slug}`}>{location.name}</label>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={selected.length === 0 || busy}
              onClick={() => setConfirm('locations')}
            >
              Recompute selected locations
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={orgSlug.length === 0 || busy}
              onClick={() => setConfirm('org')}
            >
              Whole practice
            </Button>
          </div>

          {confirm === 'locations' ? (
            <div className="space-y-2">
              <p className="text-sm">
                This recomputes visit dates for the selected locations. Visits with no location stay
                as they are. It runs on the next background pass.
              </p>
              <Button
                type="button"
                disabled={busy}
                onClick={() => visitDates.mutate({ scope: 'locations', locationSlugs: selected })}
              >
                Queue selected locations
              </Button>
            </div>
          ) : null}

          {confirm === 'org' ? (
            <div className="space-y-2">
              <p className="text-sm">
                This recomputes visit dates for the whole practice, including visits with no
                location. It runs on the next background pass.
              </p>
              <Button
                type="button"
                disabled={busy}
                onClick={() => visitDates.mutate({ scope: 'org' })}
              >
                Queue whole practice
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Queue log</CardTitle>
          <CardDescription>
            Open jobs stay on this list. Finished jobs show the newest 100.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {logQuery.isLoading ? (
            <p className="text-muted-foreground text-sm">Loading the log…</p>
          ) : logQuery.isError ? (
            <p className="text-destructive text-sm">Could not load background work.</p>
          ) : (logQuery.data?.items.length ?? 0) === 0 ? (
            <p className="text-muted-foreground text-sm">No background work yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="text-muted-foreground text-left">
                    <th className="px-2 py-2 font-medium">Time</th>
                    <th className="px-2 py-2 font-medium">Practice</th>
                    <th className="px-2 py-2 font-medium">Kind</th>
                    <th className="px-2 py-2 font-medium">Status</th>
                    <th className="px-2 py-2 font-medium">Outcome</th>
                    <th className="px-2 py-2 font-medium">Attempt</th>
                    <th className="px-2 py-2 font-medium">Error</th>
                    <th className="px-2 py-2 font-medium">Counts</th>
                  </tr>
                </thead>
                <tbody>
                  {logQuery.data?.items.map((item) => (
                    <tr key={item.slug} className="border-t">
                      <td className="px-2 py-2">{whenText(item)}</td>
                      <td className="px-2 py-2">{item.orgName}</td>
                      <td className="px-2 py-2">{backgroundWorkKindLabel(item.kind)}</td>
                      <td className="px-2 py-2">{item.status}</td>
                      <td className="px-2 py-2">{item.outcome ?? ''}</td>
                      <td className="px-2 py-2">{item.attempt}</td>
                      <td className="px-2 py-2">{item.lastError ?? ''}</td>
                      <td className="px-2 py-2">{countsText(item)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
