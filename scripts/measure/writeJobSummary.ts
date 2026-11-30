import { appendFileSync, readFileSync } from 'node:fs'

import { formatJobSummary } from './jobSummary.js'

const summaryPath = process.env.GITHUB_STEP_SUMMARY
const runId = process.env.VALUATION_RUN_ID
const runUrl = process.env.VALUATION_RUN_URL
const repoUrl = process.env.VALUATION_REPO_URL
const snapshotPath = process.env.VALUATION_INCOMING
if (
  summaryPath == null ||
  summaryPath.length === 0 ||
  runId == null ||
  runId.length === 0 ||
  runUrl == null ||
  runUrl.length === 0 ||
  repoUrl == null ||
  repoUrl.length === 0 ||
  snapshotPath == null ||
  snapshotPath.length === 0
) {
  throw new Error('job summary is missing run context')
}

const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8')) as { commitSha?: string }
const sha = snapshot.commitSha ?? ''
if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('job summary snapshot sha is not 40 hex')

const report = readFileSync(`reports/${sha}.md`, 'utf8')
const text = formatJobSummary({
  runId,
  runUrl,
  report,
  fullReportUrl: `${repoUrl}/blob/chore/valuation-history/reports/${sha}.md`,
})
appendFileSync(summaryPath, text)
