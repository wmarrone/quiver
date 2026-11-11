import { In, IsNull, type DataSource } from 'typeorm'
import { MarketingSupportListDownloadGrant } from '../../entities/MarketingSupportListDownloadGrant'
import { MarketingSupportListGuestDownload } from '../../entities/MarketingSupportListGuestDownload'
import { MarketingSupportListGuestDownloadRun } from '../../entities/MarketingSupportListGuestDownloadRun'
import { MarketingSupportListMembership } from '../../entities/MarketingSupportListMembership'
import { MarketingSupportListRun } from '../../entities/MarketingSupportListRun'
import {
  assertMarketingGrantRetrievable,
  MarketingGuestSessionError,
  MarketingHandoffError,
} from './marketingHandoff.js'
import { orderGuestRunsByNewest } from './marketingGuestRunOrder.js'

export type MarketingGuestRunsBody = {
  runs: Array<{
    runSlug: string
    evaluationAt: string
    snapshotLiveCount: number
    downloadedByYou: boolean
  }>
  earlierItems: { snapshotLiveCount: number; downloadedByYou: boolean } | null
  lastDownloadedAt: string | null
}

type RecipientHistory = {
  lastDownloadedAt: Date | null
  runIds: Set<number>
  earlier: boolean
}

function emptyHistory(): RecipientHistory {
  return { lastDownloadedAt: null, runIds: new Set<number>(), earlier: false }
}

export async function readMarketingGuestRuns(
  dataSource: DataSource,
  grantId: number,
  sessionGrantSlug: string,
): Promise<MarketingGuestRunsBody> {
  const grant = await dataSource.getRepository(MarketingSupportListDownloadGrant).findOne({
    where: { id: grantId },
  })
  if (grant == null) throw new MarketingHandoffError('not_found')
  if (grant.slug !== sessionGrantSlug) throw new MarketingGuestSessionError()
  await assertMarketingGrantRetrievable(dataSource, grant)
  const live = await liveSnapshotMembers(dataSource, grant)
  const grouped = groupLiveSnapshot(live)
  const runs = await runsForIds(dataSource, grouped.runIds)
  const history = await recipientHistory(dataSource, grant)
  return toRunsBody(runs, grouped, history)
}

async function liveSnapshotMembers(
  dataSource: DataSource,
  grant: MarketingSupportListDownloadGrant,
): Promise<MarketingSupportListMembership[]> {
  const rows = await dataSource.getRepository(MarketingSupportListMembership).find({
    where: { orgId: grant.orgId, listId: grant.listId, deactivatedAt: IsNull() },
  })
  const wanted = new Set(grant.memberSlugsJson)
  return rows.filter((row) => wanted.has(row.slug) && row.orgId === grant.orgId)
}

function groupLiveSnapshot(rows: MarketingSupportListMembership[]): {
  counts: Map<number, number>
  earlier: number
  runIds: number[]
} {
  const counts = new Map<number, number>()
  let earlier = 0
  for (const row of rows) {
    if (row.firstAddedRunId == null) {
      earlier += 1
      continue
    }
    counts.set(row.firstAddedRunId, (counts.get(row.firstAddedRunId) ?? 0) + 1)
  }
  return { counts, earlier, runIds: [...counts.keys()] }
}

async function runsForIds(
  dataSource: DataSource,
  runIds: number[],
): Promise<MarketingSupportListRun[]> {
  if (runIds.length === 0) return []
  const runs = await dataSource.getRepository(MarketingSupportListRun).find({
    where: { id: In(runIds) },
  })
  return orderGuestRunsByNewest(runs)
}

async function recipientHistory(
  dataSource: DataSource,
  grant: MarketingSupportListDownloadGrant,
): Promise<RecipientHistory> {
  if (grant.recipientEmail == null) return emptyHistory()
  const email = grant.recipientEmail
  const grants = await dataSource.getRepository(MarketingSupportListDownloadGrant).find({
    where: { orgId: grant.orgId, listId: grant.listId, recipientEmail: email },
  })
  const grantIds = grants.filter((row) => row.recipientEmail === email).map((row) => row.id)
  if (grantIds.length === 0) return emptyHistory()
  const downloads = await dataSource.getRepository(MarketingSupportListGuestDownload).find({
    where: { grantId: In(grantIds) },
  })
  return historyFromDownloads(dataSource, downloads)
}

async function historyFromDownloads(
  dataSource: DataSource,
  downloads: MarketingSupportListGuestDownload[],
): Promise<RecipientHistory> {
  let lastDownloadedAt: Date | null = null
  let earlier = false
  for (const row of downloads) {
    if (row.includesEarlierItems) earlier = true
    if (lastDownloadedAt == null || row.downloadedAt.getTime() > lastDownloadedAt.getTime()) {
      lastDownloadedAt = row.downloadedAt
    }
  }
  const downloadIds = downloads.map((row) => row.id)
  const links =
    downloadIds.length === 0
      ? []
      : await dataSource.getRepository(MarketingSupportListGuestDownloadRun).find({
          where: { downloadId: In(downloadIds) },
        })
  return { lastDownloadedAt, runIds: new Set(links.map((row) => row.runId)), earlier }
}

function toRunsBody(
  runs: MarketingSupportListRun[],
  grouped: { counts: Map<number, number>; earlier: number },
  history: RecipientHistory,
): MarketingGuestRunsBody {
  return {
    runs: runs.map((run) => ({
      runSlug: run.slug,
      evaluationAt: run.evaluationAt.toISOString(),
      snapshotLiveCount: grouped.counts.get(run.id) ?? 0,
      downloadedByYou: history.runIds.has(run.id),
    })),
    earlierItems:
      grouped.earlier === 0
        ? null
        : { snapshotLiveCount: grouped.earlier, downloadedByYou: history.earlier },
    lastDownloadedAt:
      history.lastDownloadedAt == null ? null : history.lastDownloadedAt.toISOString(),
  }
}
