import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import {
  MARKETING_SUPPORT_LIST_DEFAULT_COLUMN_KEYS,
  type MarketingSupportListColumnKey,
  type MarketingSupportListCriteria,
  type MarketingSupportListStatus,
} from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@quiver/core-ui/components/ui/tabs'
import { QueryError } from '@/components/common/QueryError'
import {
  useActivateMarketingMembership,
  useCreateMarketingSupportList,
  useMarketingSupportList,
  useMarketingSupportListMemberships,
  useMarketingSupportListRuns,
  usePreviewMarketingSupportList,
  useRunMarketingSupportList,
  useUpdateMarketingSupportList,
} from '@/hooks/useMarketingSupportLists'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useOrgContext } from '@/hooks/useOrgContext'
import { allowlistedColumnKeys } from './allowlistedColumnKeys'

const LIST_A: MarketingSupportListCriteria = {
  version: 1,
  all: [
    { type: 'event_delay', event: 'fitting_completed', delayDays: 45 },
    { type: 'not_returned' },
    { type: 'no_future_appointment_within', months: 3 },
  ],
  fitSignalAny: [
    { type: 'has_hearing_aid_fit' },
    { type: 'event_delay', event: 'fitting_completed', delayDays: 45 },
  ],
}

const LIST_B: MarketingSupportListCriteria = {
  version: 1,
  all: [
    { type: 'appointment_status', status: 'completed' },
    { type: 'event_delay', event: 'appointment_completed', delayDays: 5 },
    { type: 'appointment_types', mode: 'all', quiverKeys: [] },
    { type: 'age_min', years: 18 },
  ],
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export default function MarketingSupportListEditorRoute() {
  const { slug } = useParams<{ slug: string }>()
  const isNew = slug === 'new' || slug == null
  const navigate = useNavigate()
  const detail = useMarketingSupportList(isNew ? undefined : slug)
  const memberships = useMarketingSupportListMemberships(isNew ? undefined : slug)
  const runs = useMarketingSupportListRuns(isNew ? undefined : slug)
  const create = useCreateMarketingSupportList()
  const update = useUpdateMarketingSupportList(slug ?? '')
  const preview = usePreviewMarketingSupportList(isNew ? undefined : slug)
  const run = useRunMarketingSupportList(slug ?? '')
  const activate = useActivateMarketingMembership(slug ?? '')
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [status, setStatus] = useState<MarketingSupportListStatus>('draft')
  const [streamDedupe, setStreamDedupe] = useState(true)
  const [criteria, setCriteria] = useState<MarketingSupportListCriteria>(LIST_B)
  const [columnKeys, setColumnKeys] = useState<MarketingSupportListColumnKey[]>([
    ...MARKETING_SUPPORT_LIST_DEFAULT_COLUMN_KEYS,
  ])

  useEffect(() => {
    if (detail.data == null) return
    setName(detail.data.name)
    setDescription(detail.data.description ?? '')
    setStatus(detail.data.status)
    setStreamDedupe(detail.data.streamDedupe)
    setCriteria(detail.data.criteria)
    setColumnKeys(allowlistedColumnKeys(detail.data.columnKeys))
  }, [detail.data])

  const columnsQuery = useMemo(
    () => client.marketingSupportLists.columns(xOrgContext),
    [client, xOrgContext],
  )
  const [availableKeys, setAvailableKeys] = useState<MarketingSupportListColumnKey[]>([
    ...MARKETING_SUPPORT_LIST_DEFAULT_COLUMN_KEYS,
  ])
  useEffect(() => {
    void columnsQuery.then((r) =>
      setAvailableKeys(allowlistedColumnKeys(r.columns.map((c) => c.key))),
    )
  }, [columnsQuery])

  if (!isNew && detail.isError) {
    return <QueryError message="Could not load list." onRetry={() => void detail.refetch()} />
  }

  const save = async () => {
    try {
      if (isNew) {
        const created = await create.mutateAsync({
          name: name.trim() || 'Untitled list',
          description: description.trim() || undefined,
          status,
          streamDedupe,
          criteria,
          columnKeys,
        })
        toast.success('List created')
        navigate(`/marketing/lists/${created.slug}`, { replace: true })
        return
      }
      await update.mutateAsync({
        name: name.trim() || 'Untitled list',
        description: description.trim() || null,
        status,
        streamDedupe,
        criteria,
        columnKeys,
      })
      toast.success('List saved')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed')
    }
  }

  const runPreview = async () => {
    try {
      await preview.mutateAsync({ criteria, streamDedupe })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Preview failed')
    }
  }

  const downloadCsv = async () => {
    if (isNew || slug == null) return
    try {
      const file = await client.marketingSupportLists.downloadMembershipCsv(slug, xOrgContext)
      triggerBlobDownload(file.blob, file.filename)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'CSV download failed')
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <Link to="/marketing/lists" className="text-muted-foreground text-sm hover:underline">
            ← Support lists
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">
            {isNew ? 'New support list' : (detail.data?.name ?? 'Support list')}
          </h1>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => void save()}
            disabled={create.isPending || update.isPending}
          >
            Save
          </Button>
          {!isNew && (
            <Button
              onClick={() =>
                void run.mutateAsync().then(
                  () => toast.success('Run finished'),
                  (e: Error) => toast.error(e.message),
                )
              }
              disabled={status !== 'active' || run.isPending}
            >
              Run now
            </Button>
          )}
        </div>
      </div>

      <Tabs defaultValue="basics">
        <TabsList>
          <TabsTrigger value="basics">Basics</TabsTrigger>
          <TabsTrigger value="criteria">Criteria</TabsTrigger>
          <TabsTrigger value="columns">Columns &amp; CSV</TabsTrigger>
          <TabsTrigger value="membership">Membership</TabsTrigger>
          <TabsTrigger value="runs">Runs</TabsTrigger>
        </TabsList>

        <TabsContent value="basics" className="flex max-w-xl flex-col gap-3">
          <label className="text-sm font-medium">
            Name
            <Input className="mt-1" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="text-sm font-medium">
            Description
            <Input
              className="mt-1"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <label className="text-sm font-medium">
            Status
            <select
              className="border-input bg-background mt-1 w-full rounded-md border px-3 py-2 text-sm"
              value={status}
              onChange={(e) => setStatus(e.target.value as MarketingSupportListStatus)}
            >
              <option value="draft">Draft (preview only)</option>
              <option value="active">Active (may run)</option>
              <option value="paused">Paused</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={streamDedupe} onCheckedChange={(v) => setStreamDedupe(v === true)} />
            Stream dedupe (skip patients already on this list)
          </label>
        </TabsContent>

        <TabsContent value="criteria" className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setCriteria(LIST_A)}>
              Load List A (45-day post-fit)
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setCriteria(LIST_B)}>
              Load List B (completed appointment)
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void runPreview()}
              disabled={preview.isPending}
            >
              Refresh preview
            </Button>
          </div>
          <p className="text-muted-foreground text-sm">
            Criteria is a closed vocabulary (not SQL). Pediatric in v1 is age 18+. HAF completed is
            not a harvested type and will fail loud if selected.
          </p>
          <pre className="bg-muted max-h-64 overflow-auto rounded-md p-3 text-xs">
            {JSON.stringify(criteria, null, 2)}
          </pre>
          {preview.isError ? (
            <QueryError message="Preview failed." />
          ) : preview.data != null ? (
            <div>
              <p className="text-sm">
                {preview.data.count} match{preview.data.count === 1 ? '' : 'es'}
                {preview.data.countStatus === 'partial' ? ' (partial scan)' : ''}
              </p>
              {preview.data.sample.length === 0 ? (
                <p className="text-muted-foreground text-sm">No sample rows.</p>
              ) : (
                <ul className="mt-2 divide-y rounded-md border text-sm">
                  {preview.data.sample.map((row) => (
                    <li key={`${row.patientSlug}-${row.triggerKey}`} className="px-3 py-2">
                      {row.displayName}
                      {row.visitTypeName != null ? ` · ${row.visitTypeName}` : ''}
                      {row.visitScheduledAt != null ? ` · ${row.visitScheduledAt}` : ''}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <p className="text-muted-foreground text-sm">
              Refresh to see a live match count and sample.
            </p>
          )}
        </TabsContent>

        <TabsContent value="columns" className="flex flex-col gap-3">
          <p className="text-muted-foreground text-sm">
            These columns drive the CSV. Webhook tokens are the same set but send is not available
            in this increment.
          </p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {availableKeys.map((key) => (
              <li key={key}>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={columnKeys.includes(key)}
                    onCheckedChange={(v) => {
                      setColumnKeys((cur) =>
                        v === true ? [...cur, key] : cur.filter((k) => k !== key),
                      )
                    }}
                  />
                  {key}
                </label>
              </li>
            ))}
          </ul>
          <Button
            type="button"
            variant="outline"
            onClick={() => void downloadCsv()}
            disabled={isNew}
          >
            Download membership CSV
          </Button>
        </TabsContent>

        <TabsContent value="membership">
          {memberships.isError ? (
            <QueryError
              message="Could not load membership."
              onRetry={() => void memberships.refetch()}
            />
          ) : memberships.isLoading ? (
            <p className="text-muted-foreground text-sm">Loading membership…</p>
          ) : (memberships.data?.items.length ?? 0) === 0 ? (
            <p className="text-muted-foreground text-sm">
              No hits yet. Activate the list and run it.
            </p>
          ) : (
            <ul className="divide-y rounded-md border text-sm">
              {memberships.data?.items.map((m) => (
                <li key={m.slug} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span>
                    {m.displayName} · {m.triggerKey}
                    {m.activatedAt != null ? ' · activated' : ' · hit'}
                  </span>
                  {m.activatedAt == null && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        void activate.mutateAsync(m.slug).then(
                          () => toast.success('Marked activated'),
                          (e: Error) => toast.error(e.message),
                        )
                      }
                    >
                      Mark activated
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </TabsContent>

        <TabsContent value="runs">
          {runs.isError ? (
            <QueryError message="Could not load runs." onRetry={() => void runs.refetch()} />
          ) : (runs.data?.items.length ?? 0) === 0 ? (
            <p className="text-muted-foreground text-sm">No runs yet.</p>
          ) : (
            <ul className="divide-y rounded-md border text-sm">
              {runs.data?.items.map((r) => (
                <li key={r.slug} className="px-3 py-2">
                  {r.startedAt} · {r.matchCount} matches · {r.newHitCount} new hits · {r.status}
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
      </Tabs>
    </div>
  )
}
