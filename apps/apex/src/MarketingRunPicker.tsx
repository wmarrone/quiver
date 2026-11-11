import { useState } from 'react'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@quiver/core-ui/components/ui/tooltip'

export type MarketingRunChoice = {
  runSlug: string
  evaluationAt: string
  snapshotLiveCount: number
  downloadedByYou: boolean
}

export type MarketingRunsBody = {
  runs: MarketingRunChoice[]
  earlierItems: { snapshotLiveCount: number; downloadedByYou: boolean } | null
  lastDownloadedAt: string | null
}

type DownloadSelection = { runSlugs: string[]; earlierItems: boolean }

const RUN_CAP = 100

export function MarketingRunPicker({
  body,
  downloading,
  onDownload,
}: {
  body: MarketingRunsBody
  downloading: boolean
  onDownload: (selection: DownloadSelection | null) => void
}) {
  const [fullList, setFullList] = useState(true)
  const [checked, setChecked] = useState<Set<string>>(() => new Set())
  const [earlierChecked, setEarlierChecked] = useState(false)
  const [capMessage, setCapMessage] = useState<string | null>(null)
  const total = activeCount(body, fullList, checked, earlierChecked)
  const shortcutDisabled = body.lastDownloadedAt == null

  function chooseFullList() {
    setFullList(true)
    setChecked(new Set())
    setEarlierChecked(false)
    setCapMessage(null)
  }

  function toggleRun(slug: string, on: boolean) {
    setFullList(false)
    setChecked((prev) => {
      const next = new Set(prev)
      if (!on) {
        next.delete(slug)
        setCapMessage(null)
        return next
      }
      if (!next.has(slug) && next.size >= RUN_CAP) {
        setCapMessage('Select at most 100 runs')
        return prev
      }
      next.add(slug)
      setCapMessage(null)
      return next
    })
  }

  function toggleEarlier(on: boolean) {
    setFullList(false)
    setEarlierChecked(on)
  }

  function sinceLastDownload() {
    if (shortcutDisabled) return
    const pending = body.runs.filter((run) => !run.downloadedByYou).map((run) => run.runSlug)
    setFullList(false)
    setEarlierChecked(false)
    if (pending.length > RUN_CAP) {
      setChecked(new Set(pending.slice(0, RUN_CAP)))
      setCapMessage('Select at most 100 runs')
      return
    }
    setChecked(new Set(pending))
    setCapMessage(null)
  }

  function download() {
    if (total === 0 || downloading) return
    if (fullList) {
      onDownload(null)
      return
    }
    onDownload({
      runSlugs: body.runs.filter((run) => checked.has(run.runSlug)).map((run) => run.runSlug),
      earlierItems: earlierChecked,
    })
  }

  return (
    <TooltipProvider>
      <div className="space-y-3">
        <CheckRow label="Full list" checked={fullList} onChange={() => chooseFullList()} />
        {body.runs.map((run) => (
          <CheckRow
            key={run.runSlug}
            label={runLabel(run, body.runs)}
            checked={!fullList && checked.has(run.runSlug)}
            onChange={(on) => toggleRun(run.runSlug, on)}
          />
        ))}
        {body.earlierItems != null && (
          <CheckRow
            label={countLabel(
              'Earlier items',
              body.earlierItems.snapshotLiveCount,
              body.earlierItems.downloadedByYou,
            )}
            checked={!fullList && earlierChecked}
            onChange={toggleEarlier}
          />
        )}
        <SinceLastDownload disabled={shortcutDisabled} onClick={sinceLastDownload} />
        {capMessage != null && <p className="text-sm">{capMessage}</p>}
        {total === 0 && <p className="text-sm">No items in this selection</p>}
        <Button type="button" disabled={downloading || total === 0} onClick={download}>
          {downloading ? 'Downloading…' : 'Download CSV'}
        </Button>
      </div>
    </TooltipProvider>
  )
}

function CheckRow({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <Checkbox checked={checked} onCheckedChange={(value) => onChange(value === true)} />
      {label}
    </label>
  )
}

function SinceLastDownload({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  const button = (
    <Button type="button" variant="outline" disabled={disabled} onClick={onClick}>
      Since my last download
    </Button>
  )
  if (!disabled) return button
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">{button}</span>
      </TooltipTrigger>
      <TooltipContent>No previous download</TooltipContent>
    </Tooltip>
  )
}

function activeCount(
  body: MarketingRunsBody,
  fullList: boolean,
  checked: Set<string>,
  earlierChecked: boolean,
): number {
  if (fullList) {
    const runs = body.runs.reduce((sum, run) => sum + run.snapshotLiveCount, 0)
    return runs + (body.earlierItems?.snapshotLiveCount ?? 0)
  }
  let sum = 0
  for (const run of body.runs) {
    if (checked.has(run.runSlug)) sum += run.snapshotLiveCount
  }
  if (earlierChecked && body.earlierItems != null) sum += body.earlierItems.snapshotLiveCount
  return sum
}

function runLabel(run: MarketingRunChoice, runs: MarketingRunChoice[]): string {
  const when = new Date(run.evaluationAt)
  const day = when.toLocaleDateString()
  const sharesDay = runs.some(
    (other) =>
      other.runSlug !== run.runSlug && new Date(other.evaluationAt).toLocaleDateString() === day,
  )
  const dateLabel = sharesDay
    ? `${day} ${when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
    : day
  return countLabel(dateLabel, run.snapshotLiveCount, run.downloadedByYou)
}

function countLabel(title: string, count: number, downloadedByYou: boolean): string {
  const downloaded = downloadedByYou ? ' · Downloaded by you' : ''
  return `${title} · ${count}${downloaded}`
}
