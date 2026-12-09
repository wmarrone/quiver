import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { buildTrendCsv } from './trendCsv.js'
import { renderTrendReport } from './trendReport.js'
import type { WeeklySnapshot } from './weeklySnapshot.js'

const root = process.argv[2]
if (root == null || root.length === 0) throw new Error('rebuildTrend requires a directory')

const snapshotDir = path.join(root, 'snapshots')
const names = (await readdir(snapshotDir)).filter((name) => name.endsWith('.json')).sort()
const snapshots: WeeklySnapshot[] = []
for (const name of names) {
  snapshots.push(JSON.parse(await readFile(path.join(snapshotDir, name), 'utf8')) as WeeklySnapshot)
}
await mkdir(path.join(root, 'reports'), { recursive: true })
await writeFile(path.join(root, 'valuation-trend.csv'), buildTrendCsv(snapshots))
const ordered = [...snapshots].sort(
  (left, right) =>
    left.commitDate.localeCompare(right.commitDate) ||
    left.commitSha.localeCompare(right.commitSha),
)
for (const [index, snapshot] of ordered.entries()) {
  const through = ordered.slice(0, index + 1)
  const report = renderTrendReport({
    snapshots: through,
    commits: snapshot.commits ?? [{ sha: snapshot.commitSha, committedAt: snapshot.commitDate }],
  })
  await writeFile(path.join(root, 'reports', `${snapshot.commitSha}.md`), report)
}
