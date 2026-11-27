export const JOB_SUMMARY_CAP_BYTES = 900 * 1024

export function formatJobSummary(input: {
  runId: string
  runUrl: string
  report: string
  fullReportUrl: string
  capBytes?: number
}): string {
  const cap = input.capBytes ?? JOB_SUMMARY_CAP_BYTES
  const header = `Valuation run ${input.runId}\n${input.runUrl}\n`
  const report = input.report.endsWith('\n') ? input.report : `${input.report}\n`
  const whole = `${header}\n${report}`
  if (Buffer.byteLength(whole, 'utf8') <= cap) return whole
  const trailer = `Full report: ${input.fullReportUrl}\n`
  const prefix = `${header}\n`
  const room = cap - Buffer.byteLength(prefix, 'utf8') - Buffer.byteLength(trailer, 'utf8')
  const body = truncateAtLine(report, room)
  return `${prefix}${body}${trailer}`
}

function truncateAtLine(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return ''
  let kept = ''
  let bytes = 0
  let line = ''
  let lineBytes = 0
  const flush = (): boolean => {
    const withBreak = lineBytes + 1
    if (bytes + withBreak > maxBytes) return false
    kept += `${line}\n`
    bytes += withBreak
    line = ''
    lineBytes = 0
    return true
  }
  for (const char of text) {
    if (char === '\n') {
      if (!flush()) return kept
      continue
    }
    line += char
    lineBytes += Buffer.byteLength(char, 'utf8')
  }
  return kept
}
