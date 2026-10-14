import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import {
  MARKETING_LIST_NAME_EDITOR_HINT,
  MARKETING_SUPPORT_LIST_A_CRITERIA,
  MARKETING_SUPPORT_LIST_B_CRITERIA,
  marketingListNameField,
  MARKETING_SUPPORT_LIST_COLUMNS,
  MARKETING_SUPPORT_LIST_DEFAULT_COLUMN_KEYS,
  MARKETING_SUPPORT_LIST_EMAIL_DOMAIN_LIMIT,
  QUIVER_APPOINTMENT_TYPE_KEYS,
  normalizeEmailDomainPattern,
  summarizeCriteria,
  type MarketingSupportListColumnKey,
  type MarketingSupportListCriteria,
  type MarketingSupportListPreviewResponse,
  type MarketingSupportListMembershipItem,
  type MarketingSupportListPreviewSample,
  type MarketingSupportListDownloadListResponse,
  type MarketingSupportListRunItem,
  type MarketingSupportListStatus,
} from '@quiver/types'
import type { ColumnDef } from '@tanstack/react-table'
import { DataTable, DataTableColumnHeader } from '@quiver/core-ui/components/data-table'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@quiver/core-ui/components/ui/tabs'
import { QueryError } from '@/components/common/QueryError'
import {
  useActivateMarketingMembership,
  useBulkActivateMarketingMemberships,
  useCreateMarketingSupportList,
  useIssueMarketingDownload,
  useMarketingDownloads,
  useMarketingSupportList,
  useMarketingSupportListMemberships,
  useMarketingSupportListRuns,
  usePreviewMarketingSupportList,
  useRevokeMarketingDownload,
  useRunMarketingSupportList,
  useSendMarketingWebhook,
  useUpdateMarketingSupportList,
} from '@/hooks/useMarketingSupportLists'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useOrgContext } from '@/hooks/useOrgContext'
import { allowlistedColumnKeys } from './allowlistedColumnKeys'
import { formatDateTime } from '@/lib/format'

type Predicate = MarketingSupportListCriteria['all'][number]

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }

type CsvInviteRow = MarketingSupportListDownloadListResponse['items'][number]

function InviteTable({
  rows,
  onRevoke,
}: {
  rows: CsvInviteRow[]
  onRevoke: (slug: string) => void
}) {
  const columns = useMemo<ColumnDef<CsvInviteRow, unknown>[]>(
    () => [
      {
        id: 'maskedEmail',
        accessorFn: (row) => row.maskedEmail ?? '',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Email" />,
        cell: ({ row }) => row.original.maskedEmail ?? 'Revoked invite',
      },
      {
        id: 'status',
        accessorFn: (row) => row.status,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
      },
      {
        id: 'expiresAt',
        accessorFn: (row) => row.expiresAt,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Expires" />,
        cell: ({ row }) => formatDateTime(row.original.expiresAt, WHEN),
      },
      {
        id: 'revoke',
        enableSorting: false,
        header: () => null,
        cell: ({ row }) =>
          row.original.status !== 'revoked' && row.original.status !== 'expired' ? (
            <Button size="sm" variant="outline" onClick={() => onRevoke(row.original.slug)}>
              Revoke
            </Button>
          ) : (
            '—'
          ),
      },
    ],
    [onRevoke],
  )
  return (
    <DataTable
      data={rows}
      columns={columns}
      getRowId={(row) => row.slug}
      accessibleName="CSV invites"
      searchPlaceholder="Filter invites…"
      pageSize={10}
      pageSizeOptions={[10, 25]}
      initialSorting={[{ id: 'expiresAt', desc: true }]}
    />
  )
}

function RunsTable({ rows }: { rows: MarketingSupportListRunItem[] }) {
  const columns = useMemo<ColumnDef<MarketingSupportListRunItem, unknown>[]>(
    () => [
      {
        id: 'startedAt',
        accessorFn: (row) => row.startedAt,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Started" />,
        cell: ({ row }) => formatDateTime(row.original.startedAt, WHEN),
      },
      {
        id: 'finishedAt',
        accessorFn: (row) => row.finishedAt ?? '',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Finished" />,
        cell: ({ row }) => formatDateTime(row.original.finishedAt, WHEN),
      },
      {
        id: 'matchCount',
        accessorFn: (row) => row.matchCount,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Matches" />,
      },
      {
        id: 'newHitCount',
        accessorFn: (row) => row.newHitCount,
        header: ({ column }) => <DataTableColumnHeader column={column} title="New hits" />,
      },
      {
        id: 'status',
        accessorFn: (row) => row.status,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
      },
    ],
    [],
  )
  return (
    <DataTable
      data={rows}
      columns={columns}
      getRowId={(row) => row.slug}
      accessibleName="List runs"
      searchPlaceholder="Filter runs…"
      pageSize={10}
      pageSizeOptions={[10, 25]}
      initialSorting={[{ id: 'startedAt', desc: true }]}
    />
  )
}

function MembershipTable({
  rows,
  selected,
  onSelectedChange,
  onActivate,
  toolbar,
  isLoading = false,
}: {
  rows: MarketingSupportListMembershipItem[]
  selected: string[]
  onSelectedChange: (slugs: string[]) => void
  onActivate: (slug: string) => void
  toolbar: ReactNode
  isLoading?: boolean
}) {
  const columns = useMemo<ColumnDef<MarketingSupportListMembershipItem, unknown>[]>(
    () => [
      {
        id: 'select',
        enableSorting: false,
        header: () => null,
        cell: ({ row }) => (
          <Checkbox
            checked={selected.includes(row.original.slug)}
            onCheckedChange={(checked) =>
              onSelectedChange(
                checked === true
                  ? [...selected, row.original.slug]
                  : selected.filter((id) => id !== row.original.slug),
              )
            }
            aria-label={`Select ${row.original.displayName}`}
          />
        ),
      },
      {
        id: 'displayName',
        accessorFn: (row) => row.displayName,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
      },
      {
        id: 'visitTypeName',
        accessorFn: (row) => row.visitTypeName ?? '',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Visit type" />,
        cell: ({ row }) => row.original.visitTypeName ?? '—',
      },
      {
        id: 'visitScheduledAt',
        accessorFn: (row) => row.visitScheduledAt ?? '',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Visit date" />,
        cell: ({ row }) => formatDateTime(row.original.visitScheduledAt, WHEN),
      },
      {
        id: 'hitAt',
        accessorFn: (row) => row.hitAt,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Hit" />,
        cell: ({ row }) => formatDateTime(row.original.hitAt, WHEN),
      },
      {
        id: 'status',
        accessorFn: (row) => (row.activatedAt != null ? 'Activated' : 'Hit'),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
      },
      {
        id: 'activate',
        enableSorting: false,
        header: () => null,
        cell: ({ row }) =>
          row.original.activatedAt == null ? (
            <Button size="sm" variant="outline" onClick={() => onActivate(row.original.slug)}>
              Mark activated
            </Button>
          ) : (
            '—'
          ),
      },
    ],
    [onActivate, onSelectedChange, selected],
  )
  return (
    <DataTable
      data={rows}
      columns={columns}
      getRowId={(row) => row.slug}
      accessibleName="List membership"
      searchPlaceholder="Filter name, visit, status…"
      toolbar={toolbar}
      isLoading={isLoading}
      pageSize={25}
      pageSizeOptions={[10, 25, 50, 100]}
      initialSorting={[{ id: 'hitAt', desc: true }]}
    />
  )
}

function MatchSampleTable({
  rows,
  columnKeys,
}: {
  rows: MarketingSupportListPreviewSample[]
  columnKeys: MarketingSupportListColumnKey[]
}) {
  const columns = useMemo<ColumnDef<MarketingSupportListPreviewSample, unknown>[]>(
    () =>
      columnKeys.map((key) => {
        const header =
          MARKETING_SUPPORT_LIST_COLUMNS.find((column) => column.key === key)?.header ?? key
        return {
          id: key,
          accessorFn: (row) => row.cells[key] ?? '',
          header: ({ column }) => <DataTableColumnHeader column={column} title={header} />,
          cell: ({ getValue }) => {
            const value = String(getValue() ?? '')
            return value.length > 0 ? value : '—'
          },
        }
      }),
    [columnKeys],
  )
  if (rows.length === 0) {
    return <p className="text-muted-foreground text-sm">No matches in this sample.</p>
  }
  return (
    <DataTable
      data={rows}
      columns={columns}
      getRowId={(row) => `${row.patientSlug}-${row.triggerKey}`}
      accessibleName="Match sample"
      searchPlaceholder="Filter this sample…"
      pageSize={25}
      pageSizeOptions={[10, 25, 50, 100]}
    />
  )
}

const FAMILIES: Predicate['type'][] = [
  'event_delay',
  'appointment_status',
  'appointment_types',
  'age_min',
  'has_hearing_aid_fit',
  'not_returned',
  'no_future_appointment_within',
  'exclude_email_domains',
]

const DELAY_DAY_MAX = 3650

function wholeDelayDays(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null
  const n = Number(raw)
  if (n > DELAY_DAY_MAX) return null
  return n
}

function eventDelayDraftMessage(atLeastRaw: string, atMostRaw: string): string | null {
  const atLeast = wholeDelayDays(atLeastRaw)
  if (atLeast == null) return 'At least must be a whole number from 0 through 3650.'
  if (atMostRaw === '') return null
  const atMost = wholeDelayDays(atMostRaw)
  if (atMost == null) return 'At most must be a whole number from 0 through 3650.'
  if (atMost < atLeast) return 'At most must be at least the minimum.'
  return null
}

type EventDelayRow = Extract<Predicate, { type: 'event_delay' }>
type ExcludeEmailRow = Extract<Predicate, { type: 'exclude_email_domains' }>

function eventDelayWithWindow(
  row: EventDelayRow,
  delayDays: number,
  maxDelayDays: number | undefined,
): EventDelayRow {
  const { maxDelayDays: _dropped, ...base } = row
  if (maxDelayDays == null) return { ...base, delayDays }
  return { ...base, delayDays, maxDelayDays }
}

function blankPredicate(type: Predicate['type']): Predicate {
  switch (type) {
    case 'event_delay':
      return { type, event: 'appointment_completed', delayDays: 5 }
    case 'appointment_status':
      return { type, status: 'completed' }
    case 'appointment_types':
      return { type, mode: 'all', quiverKeys: [] }
    case 'age_min':
      return { type, years: 18 }
    case 'no_future_appointment_within':
      return { type, months: 3 }
    case 'has_hearing_aid_fit':
    case 'not_returned':
      return { type }
    case 'exclude_email_domains':
      return { type, domains: [], excludeMissingEmail: false }
    default:
      return { type: 'age_min', years: 18 }
  }
}

/** Incomplete domain rules stay on screen and are left out of preview and save. */
function criteriaForMatch(criteria: MarketingSupportListCriteria): MarketingSupportListCriteria {
  return {
    ...criteria,
    all: criteria.all.filter(
      (row) =>
        row.type !== 'exclude_email_domains' || row.domains.length > 0 || row.excludeMissingEmail,
    ),
  }
}

function move<T>(items: T[], index: number, dir: -1 | 1): T[] {
  const next = index + dir
  if (next < 0 || next >= items.length) return items
  const copy = [...items]
  const [row] = copy.splice(index, 1)
  copy.splice(next, 0, row!)
  return copy
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  window.setTimeout(() => {
    a.remove()
    URL.revokeObjectURL(url)
  }, 1500)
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
  const bulkActivate = useBulkActivateMarketingMemberships(slug ?? '')
  const sendWebhook = useSendMarketingWebhook(slug ?? '')
  const issueDownload = useIssueMarketingDownload(slug ?? '')
  const downloads = useMarketingDownloads(isNew ? undefined : slug)
  const revokeDownload = useRevokeMarketingDownload(slug ?? '')
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()

  const [name, setName] = useState('')
  const [nameError, setNameError] = useState<string | null>(null)
  const [description, setDescription] = useState('')
  const [status, setStatus] = useState<MarketingSupportListStatus>('draft')
  const [streamDedupe, setStreamDedupe] = useState(true)
  const [criteria, setCriteria] = useState<MarketingSupportListCriteria>({ version: 1, all: [] })
  const [eventDelayDrafts, setEventDelayDrafts] = useState<
    Record<number, { atLeast: string; atMost: string }>
  >({})
  const [domainEntry, setDomainEntry] = useState<
    Record<number, { input: string; message: string | null }>
  >({})
  const [columnKeys, setColumnKeys] = useState<MarketingSupportListColumnKey[]>([
    ...MARKETING_SUPPORT_LIST_DEFAULT_COLUMN_KEYS,
  ])
  const [webhookUrl, setWebhookUrl] = useState('')
  const [webhookMethod, setWebhookMethod] = useState<'GET' | 'POST'>('POST')
  const [webhookTemplate, setWebhookTemplate] = useState('')
  const [headerNames, setHeaderNames] = useState<string[]>([])
  const [headerDraft, setHeaderDraft] = useState<{ name: string; value: string }>({
    name: '',
    value: '',
  })
  const [previewData, setPreviewData] = useState<MarketingSupportListPreviewResponse | null>(null)
  const [previewStale, setPreviewStale] = useState(true)
  const [confirmRun, setConfirmRun] = useState(false)
  const [inviteEmails, setInviteEmails] = useState('')
  const [hydrated, setHydrated] = useState<string | null>(null)
  const [selectedMembers, setSelectedMembers] = useState<string[]>([])
  const [sending, setSending] = useState(false)
  const stopSend = useRef(false)
  const previewGen = useRef(0)
  const previewAbort = useRef<AbortController | null>(null)

  useEffect(() => {
    if (detail.data == null) return
    setName(detail.data.name)
    setDescription(detail.data.description ?? '')
    setStatus(detail.data.status)
    setStreamDedupe(detail.data.streamDedupe)
    setCriteria(detail.data.criteria)
    setEventDelayDrafts({})
    setDomainEntry({})
    setColumnKeys(allowlistedColumnKeys(detail.data.columnKeys))
    setWebhookUrl(detail.data.webhookUrl ?? '')
    setWebhookMethod(detail.data.webhookMethod ?? 'POST')
    setWebhookTemplate(detail.data.webhookTemplate ?? '')
    setHeaderNames(detail.data.webhookHeaderNames)
  }, [detail.data])

  const matchCriteria = useMemo(() => criteriaForMatch(criteria), [criteria])

  const plainEnglish = useMemo(
    () => summarizeCriteria(matchCriteria, streamDedupe),
    [matchCriteria, streamDedupe],
  )

  useEffect(() => {
    setPreviewStale(true)
    previewAbort.current?.abort()
    const controller = new AbortController()
    previewAbort.current = controller
    const id = ++previewGen.current
    const timer = setTimeout(() => {
      void preview
        .mutateAsync({
          criteria: matchCriteria,
          streamDedupe,
          columnKeys,
          signal: controller.signal,
        })
        .then((data) => {
          if (previewGen.current !== id || controller.signal.aborted) return
          setPreviewData(data)
          setPreviewStale(false)
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError'))
            return
          if (previewGen.current === id) setPreviewStale(true)
        })
    }, 400)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
    // preview.mutateAsync identity changes; the draft fields are the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchCriteria, streamDedupe, columnKeys, slug])

  const eventDelayDraftBlocked = Object.values(eventDelayDrafts).some(
    (draft) => eventDelayDraftMessage(draft.atLeast, draft.atMost) != null,
  )
  const excludeDraftBlocked = criteria.all.some((row, index) => {
    if (row.type !== 'exclude_email_domains') return false
    if (row.domains.length === 0 && !row.excludeMissingEmail) return true
    return (domainEntry[index]?.input ?? '').trim().length > 0
  })
  const criteriaDraftBlocked = eventDelayDraftBlocked || excludeDraftBlocked

  if (!isNew && detail.isError) {
    return <QueryError message="Could not load list." onRetry={() => void detail.refetch()} />
  }

  const save = async () => {
    if (criteriaDraftBlocked) return
    const parsedName = marketingListNameField.safeParse(name)
    if (!parsedName.success) {
      setNameError(parsedName.error.issues[0]?.message ?? 'name is required')
      return
    }
    setNameError(null)
    const payload = {
      name: parsedName.data,
      description: description.trim() || null,
      status,
      streamDedupe,
      criteria: matchCriteria,
      columnKeys,
      webhook:
        webhookUrl.trim().length === 0
          ? null
          : {
              url: webhookUrl.trim(),
              method: webhookMethod,
              template: webhookTemplate,
              headers: [
                ...headerNames.map((headerName) => ({ name: headerName })),
                ...(headerDraft.name.trim().length > 0
                  ? [{ name: headerDraft.name.trim(), value: headerDraft.value }]
                  : []),
              ],
            },
    }
    if (isNew) {
      const created = await create.mutateAsync({
        ...payload,
        description: payload.description ?? undefined,
      })
      toast.success('List created')
      navigate(`/marketing/lists/${created.slug}`, { replace: true })
      return created
    }
    const saved = await update.mutateAsync(payload)
    toast.success('List saved')
    return saved
  }

  const sendUntilDone = async (memberSlugs?: string[]) => {
    stopSend.current = false
    setSending(true)
    try {
      let remaining = 1
      while (remaining > 0 && !stopSend.current) {
        const result = await sendWebhook.mutateAsync(memberSlugs)
        remaining = result.remaining
        toast.message(`Sent ${result.sent}, failed ${result.failed}, remaining ${result.remaining}`)
        if (result.sent === 0) break
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Send failed')
    } finally {
      setSending(false)
    }
  }

  const downloadCsv = async () => {
    if (isNew || slug == null) return
    const file = await client.marketingSupportLists.downloadMembershipCsv(slug, xOrgContext)
    triggerBlobDownload(file.blob, file.filename)
  }

  const setPredicate = (index: number, next: Predicate) => {
    setCriteria((cur) => ({ ...cur, all: cur.all.map((row, i) => (i === index ? next : row)) }))
  }

  const clearEventDelayDraft = (index: number) => {
    setEventDelayDrafts((cur) => {
      if (cur[index] == null) return cur
      const next = { ...cur }
      delete next[index]
      return next
    })
  }

  const dropEventDelayDraft = (index: number) => {
    setEventDelayDrafts((cur) => {
      const next: Record<number, { atLeast: string; atMost: string }> = {}
      for (const [key, value] of Object.entries(cur)) {
        const i = Number(key)
        if (i < index) next[i] = value
        else if (i > index) next[i - 1] = value
      }
      return next
    })
  }

  const clearDomainEntry = (index: number) => {
    setDomainEntry((cur) => {
      if (cur[index] == null) return cur
      const next = { ...cur }
      delete next[index]
      return next
    })
  }

  const dropDomainEntry = (index: number) => {
    setDomainEntry((cur) => {
      const next: Record<number, { input: string; message: string | null }> = {}
      for (const [key, value] of Object.entries(cur)) {
        const i = Number(key)
        if (i < index) next[i] = value
        else if (i > index) next[i - 1] = value
      }
      return next
    })
  }

  const addExcludedDomain = (index: number, row: ExcludeEmailRow) => {
    const raw = domainEntry[index]?.input ?? ''
    const normalized = normalizeEmailDomainPattern(raw)
    if (normalized == null) {
      setDomainEntry((cur) => ({
        ...cur,
        [index]: {
          input: raw,
          message: 'Domain must be a host like example.com or *.example.com.',
        },
      }))
      return
    }
    if (row.domains.length >= MARKETING_SUPPORT_LIST_EMAIL_DOMAIN_LIMIT) {
      setDomainEntry((cur) => ({
        ...cur,
        [index]: {
          input: raw,
          message: `A list can exclude at most ${MARKETING_SUPPORT_LIST_EMAIL_DOMAIN_LIMIT} domains.`,
        },
      }))
      return
    }
    setDomainEntry((cur) => ({ ...cur, [index]: { input: '', message: null } }))
    if (row.domains.includes(normalized)) return
    setPredicate(index, { ...row, domains: [...row.domains, normalized] })
  }

  const applyEventDelay = (
    index: number,
    row: EventDelayRow,
    atLeastRaw: string,
    atMostRaw: string,
  ) => {
    const holdDraft = () => {
      setEventDelayDrafts((cur) => ({
        ...cur,
        [index]: { atLeast: atLeastRaw, atMost: atMostRaw },
      }))
    }
    const delayDays = wholeDelayDays(atLeastRaw)
    if (delayDays == null) {
      holdDraft()
      return
    }
    if (atMostRaw === '') {
      clearEventDelayDraft(index)
      setPredicate(index, eventDelayWithWindow(row, delayDays, undefined))
      return
    }
    const maxDelayDays = wholeDelayDays(atMostRaw)
    if (maxDelayDays == null || maxDelayDays < delayDays) {
      holdDraft()
      return
    }
    clearEventDelayDraft(index)
    setPredicate(index, eventDelayWithWindow(row, delayDays, maxDelayDays))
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
        <div className="flex flex-col items-end gap-1">
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={criteriaDraftBlocked}
              onClick={() => void save().catch((e: Error) => toast.error(e.message))}
            >
              Save
            </Button>
            {!isNew && (
              <Button
                onClick={() => setConfirmRun(true)}
                disabled={status !== 'active' || run.isPending || criteriaDraftBlocked}
              >
                Run now
              </Button>
            )}
          </div>
          {nameError != null && (
            <p className="text-destructive text-sm" role="alert">
              {nameError}
            </p>
          )}
          {criteriaDraftBlocked && (
            <p className="text-destructive text-sm">
              {eventDelayDraftBlocked
                ? 'Fix the event delay before saving or running.'
                : 'Finish the email domain rule before saving or running.'}
            </p>
          )}
        </div>
      </div>

      {confirmRun && (
        <div className="rounded-md border p-3 text-sm">
          <p>
            {previewStale ? 'Preview is refreshing. ' : ''}
            {previewData != null ? `${previewData.count} matches. ` : ''}
            Save this draft and write hits?
          </p>
          {previewData != null && previewData.sample.length > 0 && (
            <ul className="mt-2 text-sm">
              {previewData.sample.slice(0, 8).map((row) => (
                <li key={`${row.patientSlug}-${row.triggerKey}`}>{row.displayName}</li>
              ))}
            </ul>
          )}
          <div className="mt-2 flex gap-2">
            <Button
              size="sm"
              disabled={previewStale || preview.isPending || criteriaDraftBlocked}
              onClick={() =>
                void save()
                  .then((saved) => {
                    if (saved == null) return
                    return run.mutateAsync()
                  })
                  .then((finished) => {
                    if (finished == null) return
                    setConfirmRun(false)
                    toast.success('Run finished')
                  })
                  .catch((e: Error) => toast.error(e.message))
              }
            >
              Confirm run
            </Button>
            <Button size="sm" variant="outline" onClick={() => setConfirmRun(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      <Tabs defaultValue="basics">
        <TabsList>
          <TabsTrigger value="basics">Basics</TabsTrigger>
          <TabsTrigger value="criteria">Criteria</TabsTrigger>
          <TabsTrigger value="columns">Columns</TabsTrigger>
          <TabsTrigger value="delivery">Delivery</TabsTrigger>
          <TabsTrigger value="membership">Membership</TabsTrigger>
          <TabsTrigger value="runs">Runs</TabsTrigger>
        </TabsList>

        <TabsContent value="basics" className="flex max-w-xl flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium" htmlFor="marketing-list-name">
              Name
            </label>
            <Input
              id="marketing-list-name"
              className="mt-1"
              value={name}
              aria-invalid={nameError != null}
              aria-describedby="marketing-list-name-hint"
              onChange={(e) => setName(e.target.value)}
            />
            <p id="marketing-list-name-hint" className="text-muted-foreground text-sm">
              {MARKETING_LIST_NAME_EDITOR_HINT}
            </p>
            {nameError != null && <p className="text-destructive text-sm">{nameError}</p>}
          </div>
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
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setEventDelayDrafts({})
                setDomainEntry({})
                setCriteria(MARKETING_SUPPORT_LIST_A_CRITERIA)
                setStreamDedupe(false)
              }}
            >
              Load List A (45-day post-fit)
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setEventDelayDrafts({})
                setDomainEntry({})
                setCriteria(MARKETING_SUPPORT_LIST_B_CRITERIA)
                setStreamDedupe(true)
              }}
            >
              Load List B (completed appointment)
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setCriteria((cur) => ({ ...cur, all: [...cur.all, blankPredicate('age_min')] }))
              }
            >
              Add rule
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setPreviewStale(true)
                previewAbort.current?.abort()
                const controller = new AbortController()
                previewAbort.current = controller
                const id = ++previewGen.current
                void preview
                  .mutateAsync({
                    criteria: matchCriteria,
                    streamDedupe,
                    columnKeys,
                    signal: controller.signal,
                  })
                  .then((data) => {
                    if (previewGen.current !== id) return
                    setPreviewData(data)
                    setPreviewStale(false)
                  })
                  .catch((e: Error) => {
                    if (controller.signal.aborted || e.name === 'AbortError') return
                    toast.error(e.message)
                  })
              }}
            >
              Refresh
            </Button>
          </div>
          <p className="text-sm">{plainEnglish}</p>
          <ul className="flex flex-col gap-2">
            {criteria.all.map((row, index) => (
              <li
                key={`${row.type}-${index}`}
                className="flex flex-wrap items-center gap-2 rounded-md border p-2"
              >
                <select
                  className="rounded-md border px-2 py-1 text-sm"
                  value={row.type}
                  onChange={(e) => {
                    clearEventDelayDraft(index)
                    clearDomainEntry(index)
                    setPredicate(index, blankPredicate(e.target.value as Predicate['type']))
                  }}
                >
                  {FAMILIES.map((family) => (
                    <option key={family} value={family}>
                      {family}
                    </option>
                  ))}
                </select>
                {row.type === 'event_delay' &&
                  (() => {
                    const draft = eventDelayDrafts[index]
                    const atLeastShown = draft?.atLeast ?? String(row.delayDays)
                    const atMostShown =
                      draft?.atMost ?? (row.maxDelayDays != null ? String(row.maxDelayDays) : '')
                    const draftMessage =
                      draft == null ? null : eventDelayDraftMessage(atLeastShown, atMostShown)
                    return (
                      <>
                        <select
                          className="rounded-md border px-2 py-1 text-sm"
                          value={row.event}
                          onChange={(e) => {
                            clearEventDelayDraft(index)
                            setPredicate(index, {
                              ...row,
                              event: e.target.value as typeof row.event,
                            })
                          }}
                        >
                          <option value="fitting_completed">fitting_completed</option>
                          <option value="appointment_completed">appointment_completed</option>
                          <option value="ha_fit">ha_fit</option>
                          <option value="haf_completed">haf_completed</option>
                        </select>
                        <label className="flex items-center gap-1 text-sm">
                          at least
                          <Input
                            className="w-24"
                            type="number"
                            min={0}
                            max={DELAY_DAY_MAX}
                            aria-label="At least days"
                            value={atLeastShown}
                            onChange={(e) =>
                              applyEventDelay(index, row, e.target.value, atMostShown)
                            }
                          />
                          days
                        </label>
                        <label className="flex items-center gap-1 text-sm">
                          at most
                          <Input
                            className="w-24"
                            type="number"
                            min={0}
                            max={DELAY_DAY_MAX}
                            aria-label="At most days"
                            value={atMostShown}
                            onChange={(e) =>
                              applyEventDelay(index, row, atLeastShown, e.target.value)
                            }
                          />
                          days
                        </label>
                        {draftMessage != null && (
                          <p className="text-destructive text-sm">{draftMessage}</p>
                        )}
                      </>
                    )
                  })()}
                {row.type === 'exclude_email_domains' && (
                  <>
                    <Input
                      className="w-44"
                      aria-label="Email domain"
                      placeholder="example.com or *.example.com"
                      value={domainEntry[index]?.input ?? ''}
                      onChange={(e) =>
                        setDomainEntry((cur) => ({
                          ...cur,
                          [index]: { input: e.target.value, message: null },
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          addExcludedDomain(index, row)
                        }
                      }}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={row.domains.length >= MARKETING_SUPPORT_LIST_EMAIL_DOMAIN_LIMIT}
                      onClick={() => addExcludedDomain(index, row)}
                    >
                      Add
                    </Button>
                    {row.domains.map((domain) => (
                      <span
                        key={domain}
                        className="flex items-center gap-1 rounded-md border px-2 py-1 text-sm"
                      >
                        {domain}
                        <button
                          type="button"
                          className="text-muted-foreground"
                          aria-label={`Remove ${domain}`}
                          onClick={() =>
                            setPredicate(index, {
                              ...row,
                              domains: row.domains.filter((item) => item !== domain),
                            })
                          }
                        >
                          ×
                        </button>
                      </span>
                    ))}
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={row.excludeMissingEmail}
                        onCheckedChange={(checked) =>
                          setPredicate(index, { ...row, excludeMissingEmail: checked === true })
                        }
                      />
                      Exclude patients with no email
                    </label>
                    {(() => {
                      const entry = domainEntry[index]
                      const pending = (entry?.input ?? '').trim().length > 0
                      const message =
                        entry?.message ??
                        (pending && row.domains.length >= MARKETING_SUPPORT_LIST_EMAIL_DOMAIN_LIMIT
                          ? `A list can exclude at most ${MARKETING_SUPPORT_LIST_EMAIL_DOMAIN_LIMIT} domains.`
                          : row.domains.length === 0 && !row.excludeMissingEmail
                            ? 'Add a domain or exclude patients with no email.'
                            : pending
                              ? 'Add the domain or clear the field.'
                              : null)
                      return message != null ? (
                        <p className="text-destructive text-sm">{message}</p>
                      ) : null
                    })()}
                  </>
                )}
                {row.type === 'age_min' && (
                  <label className="flex items-center gap-1 text-sm">
                    <Input
                      className="w-24"
                      type="number"
                      aria-label="Minimum age in years"
                      value={row.years}
                      onChange={(e) =>
                        setPredicate(index, { ...row, years: Number(e.target.value) })
                      }
                    />
                    years
                  </label>
                )}
                {row.type === 'no_future_appointment_within' && (
                  <label className="flex items-center gap-1 text-sm">
                    <Input
                      className="w-24"
                      type="number"
                      aria-label="Months with no future visit"
                      value={row.months}
                      onChange={(e) =>
                        setPredicate(index, { ...row, months: Number(e.target.value) })
                      }
                    />
                    months
                  </label>
                )}
                {row.type === 'appointment_types' && (
                  <select
                    className="rounded-md border px-2 py-1 text-sm"
                    value={row.mode}
                    onChange={(e) =>
                      setPredicate(index, {
                        ...row,
                        mode: e.target.value as typeof row.mode,
                      })
                    }
                  >
                    <option value="all">all</option>
                    <option value="include">include</option>
                    <option value="exclude">exclude</option>
                  </select>
                )}
                {row.type === 'appointment_types' && row.mode !== 'all' && (
                  <select
                    className="rounded-md border px-2 py-1 text-sm"
                    multiple
                    value={[...row.quiverKeys]}
                    onChange={(e) =>
                      setPredicate(index, {
                        ...row,
                        quiverKeys: Array.from(e.target.selectedOptions).map(
                          (option) => option.value as (typeof QUIVER_APPOINTMENT_TYPE_KEYS)[number],
                        ),
                      })
                    }
                  >
                    {QUIVER_APPOINTMENT_TYPE_KEYS.map((key) => (
                      <option key={key} value={key}>
                        {key}
                      </option>
                    ))}
                  </select>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    dropEventDelayDraft(index)
                    dropDomainEntry(index)
                    setCriteria((cur) => ({ ...cur, all: cur.all.filter((_, i) => i !== index) }))
                  }}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
          {preview.isPending && (
            <p className="text-muted-foreground text-sm">Refreshing preview…</p>
          )}
          {previewStale && previewData != null && (
            <p className="text-sm">Count is stale until the refresh finishes.</p>
          )}
          {previewData != null && (
            <div className="flex flex-col gap-2">
              <p className="text-sm">
                {previewData.count} match{previewData.count === 1 ? '' : 'es'}
              </p>
              <MatchSampleTable rows={previewData.sample} columnKeys={columnKeys} />
            </div>
          )}
        </TabsContent>

        <TabsContent value="columns" className="flex flex-col gap-3">
          <ul className="flex flex-col gap-1">
            {columnKeys.map((key, index) => (
              <li key={key} className="flex items-center gap-2 text-sm">
                <span>{key}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setColumnKeys((cur) => move(cur, index, -1))}
                >
                  Up
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setColumnKeys((cur) => move(cur, index, 1))}
                >
                  Down
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setColumnKeys((cur) => cur.filter((item) => item !== key))}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            {MARKETING_SUPPORT_LIST_COLUMNS.filter((col) => !columnKeys.includes(col.key)).map(
              (col) => (
                <Button
                  key={col.key}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setColumnKeys((cur) => [...cur, col.key])}
                >
                  Add {col.header}
                </Button>
              ),
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => void downloadCsv().catch((e: Error) => toast.error(e.message))}
            disabled={isNew}
          >
            Download membership CSV
          </Button>
        </TabsContent>

        <TabsContent value="delivery" className="flex flex-col gap-3">
          <Tabs defaultValue="webhook">
            <TabsList>
              <TabsTrigger value="webhook">Webhook</TabsTrigger>
              <TabsTrigger value="csv">CSV invite</TabsTrigger>
            </TabsList>
            <TabsContent value="webhook" className="flex flex-col gap-3">
              <label className="text-sm font-medium">
                Partner URL
                <Input
                  className="mt-1"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://partner.example/hook"
                />
              </label>
              <label className="text-sm font-medium">
                Method
                <select
                  className="border-input mt-1 w-full rounded-md border px-3 py-2 text-sm"
                  value={webhookMethod}
                  onChange={(e) => setWebhookMethod(e.target.value as 'GET' | 'POST')}
                >
                  <option value="POST">POST</option>
                  <option value="GET">GET</option>
                </select>
              </label>
              <ul className="flex flex-col gap-1 text-sm">
                {headerNames.length === 0 ? (
                  <li className="text-muted-foreground text-xs">No saved headers.</li>
                ) : (
                  headerNames.map((headerName) => (
                    <li key={headerName} className="flex items-center gap-2">
                      <span>{headerName}</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setHeaderNames((cur) => cur.filter((name) => name !== headerName))
                        }
                      >
                        Remove
                      </Button>
                    </li>
                  ))
                )}
              </ul>
              <div className="flex gap-2">
                <Input
                  placeholder="Header name"
                  value={headerDraft.name}
                  onChange={(e) => setHeaderDraft((cur) => ({ ...cur, name: e.target.value }))}
                />
                <Input
                  placeholder="Header value"
                  value={headerDraft.value}
                  onChange={(e) => setHeaderDraft((cur) => ({ ...cur, value: e.target.value }))}
                />
              </div>
              <label className="text-sm font-medium">
                Template
                <textarea
                  className="border-input mt-1 min-h-24 w-full rounded-md border p-2 font-mono text-xs"
                  value={webhookTemplate}
                  onChange={(e) => setWebhookTemplate(e.target.value)}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                {columnKeys.map((key) => (
                  <Button
                    key={key}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setWebhookTemplate((cur) => `${cur}{{${key}}}`)}
                  >
                    {`{{${key}}}`}
                  </Button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    void client.marketingSupportLists
                      .previewWebhook(
                        {
                          template: webhookTemplate,
                          criteria: matchCriteria,
                          streamDedupe,
                          columnKeys,
                          ...(isNew || slug == null ? {} : { listSlug: slug }),
                        },
                        xOrgContext,
                      )
                      .then((result) => setHydrated(result.body))
                      .catch((e: Error) => toast.error(e.message))
                  }
                >
                  Preview hydrated payload
                </Button>
                <Button
                  type="button"
                  disabled={isNew || status === 'paused' || sending}
                  onClick={() => void sendUntilDone()}
                >
                  Send unactivated
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isNew || status === 'paused' || sending || selectedMembers.length === 0}
                  onClick={() => void sendUntilDone(selectedMembers)}
                >
                  Send selected
                </Button>
                {sending && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      stopSend.current = true
                    }}
                  >
                    Stop send
                  </Button>
                )}
              </div>
              {hydrated != null && (
                <pre className="bg-muted overflow-auto rounded-md p-3 text-xs">{hydrated}</pre>
              )}
            </TabsContent>
            <TabsContent value="csv" className="flex flex-col gap-3">
              <div className="flex max-w-xl flex-col gap-2">
                <label className="text-sm font-medium">
                  Invite CSV recipients
                  <textarea
                    className="border-input mt-1 min-h-20 w-full rounded-md border p-2 text-sm"
                    placeholder="One email per line"
                    value={inviteEmails}
                    onChange={(e) => setInviteEmails(e.target.value)}
                  />
                </label>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isNew || status === 'paused' || issueDownload.isPending}
                  onClick={() => {
                    const emails = inviteEmails
                      .split(/[\s,;]+/)
                      .map((email) => email.trim())
                      .filter((email) => email.length > 0)
                    if (emails.length === 0) {
                      toast.error('Enter at least one email')
                      return
                    }
                    void issueDownload
                      .mutateAsync(emails)
                      .then((result) => {
                        if (result.unsent.length > 0) {
                          setInviteEmails(result.unsent.join('\n'))
                          toast.error(
                            `Sent ${result.items.length}. ${result.unsent.length} could not be mailed. Those addresses stayed in the box and can be sent again.`,
                          )
                          return
                        }
                        setInviteEmails('')
                        toast.success('Invites sent')
                      })
                      .catch((e: Error) => toast.error(e.message))
                  }}
                >
                  Send invites
                </Button>
              </div>
              {downloads.isLoading ? (
                <p className="text-muted-foreground text-sm">Loading invites…</p>
              ) : downloads.isError ? (
                <QueryError
                  message="Could not load invites."
                  onRetry={() => void downloads.refetch()}
                />
              ) : (downloads.data?.items.length ?? 0) === 0 ? (
                <p className="text-muted-foreground text-sm">No CSV invites yet.</p>
              ) : (
                <InviteTable
                  rows={downloads.data?.items ?? []}
                  onRevoke={(grantSlug) =>
                    void revokeDownload
                      .mutateAsync(grantSlug)
                      .then(() => toast.success('Invite revoked'))
                      .catch((e: Error) => toast.error(e.message))
                  }
                />
              )}
            </TabsContent>
          </Tabs>
        </TabsContent>

        <TabsContent value="membership" className="flex flex-col gap-3">
          {memberships.isError ? (
            <QueryError
              message="Could not load membership."
              onRetry={() => void memberships.refetch()}
            />
          ) : (memberships.data?.items.length ?? 0) === 0 && !memberships.isLoading ? (
            <p className="text-muted-foreground text-sm">No hits yet.</p>
          ) : (
            <MembershipTable
              rows={memberships.data?.items ?? []}
              selected={selectedMembers}
              onSelectedChange={setSelectedMembers}
              onActivate={(memberSlug) =>
                void activate
                  .mutateAsync(memberSlug)
                  .then(() => toast.success('Marked activated'))
                  .catch((e: Error) => toast.error(e.message))
              }
              isLoading={memberships.isLoading}
              toolbar={
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isNew}
                    onClick={() => void downloadCsv().catch((e: Error) => toast.error(e.message))}
                  >
                    Download CSV
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={selectedMembers.length === 0 || bulkActivate.isPending}
                    onClick={() =>
                      void bulkActivate
                        .mutateAsync(selectedMembers)
                        .then(() => {
                          setSelectedMembers([])
                          toast.success('Marked activated')
                        })
                        .catch((e: Error) => toast.error(e.message))
                    }
                  >
                    Mark selected activated
                  </Button>
                </>
              }
            />
          )}
        </TabsContent>

        <TabsContent value="runs" className="flex flex-col gap-3">
          {(runs.data?.items.length ?? 0) === 0 ? (
            <p className="text-muted-foreground text-sm">No runs yet.</p>
          ) : (
            <RunsTable rows={runs.data?.items ?? []} />
          )}
        </TabsContent>
      </Tabs>
    </div>
  )
}
