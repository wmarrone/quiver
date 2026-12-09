import { describe, expect, it } from 'vitest'

import { formatJobSummary, JOB_SUMMARY_CAP_BYTES } from '../jobSummary.js'

const runId = '4242'
const runUrl = 'https://github.com/example/quiver/actions/runs/4242'
const fullReportUrl =
  'https://github.com/example/quiver/blob/chore/valuation-history/reports/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.md'

describe('QVR-248-RD248C2-1', () => {
  it('appends a short report in full and keeps the run id and link', () => {
    const report = '# Valuation\n\nsloc_prod 10'
    const text = formatJobSummary({ runId, runUrl, report, fullReportUrl })
    expect(text.startsWith(`Valuation run ${runId}\n${runUrl}\n`)).toBe(true)
    expect(text).toContain(`${report}\n`)
    expect(text).not.toContain('Full report:')
    expect(JOB_SUMMARY_CAP_BYTES).toBe(900 * 1024)
  })

  it('truncates a long report on a line boundary and links to the full file', () => {
    const kept = 'line-kept\n'
    const dropped = 'line-dropped-and-not-a-prefix\n'
    const report = kept.repeat(20) + dropped.repeat(20)
    const cap = Buffer.byteLength(`Valuation run ${runId}\n${runUrl}\n\n${kept.repeat(3)}`, 'utf8')
    const text = formatJobSummary({
      runId,
      runUrl,
      report,
      fullReportUrl,
      capBytes: cap + Buffer.byteLength(`Full report: ${fullReportUrl}\n`, 'utf8'),
    })
    expect(text.startsWith(`Valuation run ${runId}\n${runUrl}\n`)).toBe(true)
    expect(text).toContain(kept.trim())
    expect(text).not.toContain('line-dropped')
    expect(text.endsWith(`Full report: ${fullReportUrl}\n`)).toBe(true)
    expect(Buffer.byteLength(text, 'utf8')).toBeLessThanOrEqual(
      cap + Buffer.byteLength(`Full report: ${fullReportUrl}\n`, 'utf8'),
    )
    const body = text.slice(text.indexOf('\n\n') + 2, text.lastIndexOf('Full report:'))
    expect(body.endsWith('\n')).toBe(true)
    expect(body.split('\n').every((line) => line === 'line-kept' || line === '')).toBe(true)
  })
})
