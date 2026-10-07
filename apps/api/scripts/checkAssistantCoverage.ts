import { readFileSync, writeFileSync } from 'node:fs'

type FileCoverage = {
  s: Record<string, number>
  b: Record<string, number[]>
  statementMap: Record<string, { start: { line: number } }>
  branchMap?: Record<string, unknown>
}

type CoverageJson = Record<string, FileCoverage>

const required = [
  'apps/api/src/routes/assistantAuth.ts',
  'apps/api/src/routes/assistantGrant.ts',
  'apps/api/src/routes/assistantMcp.ts',
  'apps/api/src/routes/assistantOauthToken.ts',
  'apps/api/src/routes/assistantPages.ts',
  'apps/api/src/services/assistant/typeormAssistantStore.ts',
  'apps/api/src/services/assistant/AssistantGrantService.ts',
  'apps/api/src/services/assistant/AssistantOAuthTransactionService.ts',
  'apps/api/src/services/assistant/assistantCrypto.ts',
  'apps/api/src/services/assistant/assistantLimiter.ts',
  'apps/api/src/services/assistant/assistantRuntime.ts',
  'apps/api/src/services/assistant/assistantStore.ts',
  'apps/api/src/middleware/assistantBearer.ts',
  'apps/api/src/services/cognito/CognitoAccessTokenVerifier.ts',
  'apps/api/src/services/cognito/cognitoJwks.ts',
  'apps/api/src/mcp/composeRequest.ts',
  'apps/api/src/mcp/getPracticeTool.ts',
]

function load(file: string): CoverageJson {
  return JSON.parse(readFileSync(file, 'utf8')) as CoverageJson
}

function merge(left: CoverageJson, right: CoverageJson): CoverageJson {
  const out: CoverageJson = structuredClone(left)
  for (const [file, coverage] of Object.entries(right)) {
    const existing = out[file]
    if (existing == null) {
      out[file] = coverage
      continue
    }
    for (const [id, hits] of Object.entries(coverage.s)) {
      existing.s[id] = (existing.s[id] ?? 0) + hits
      if (existing.statementMap[id] == null) existing.statementMap[id] = coverage.statementMap[id]
    }
    for (const [id, arms] of Object.entries(coverage.b)) {
      const current = existing.b[id]
      if (current == null) {
        existing.b[id] = arms
        existing.branchMap ??= {}
        existing.branchMap[id] = coverage.branchMap?.[id]
        continue
      }
      existing.b[id] = current.map((count, index) => count + (arms[index] ?? 0))
    }
  }
  return out
}

function linePercent(file: FileCoverage): number {
  const hitsByLine = new Map<number, number>()
  for (const [id, meta] of Object.entries(file.statementMap)) {
    const line = meta.start.line
    hitsByLine.set(line, (hitsByLine.get(line) ?? 0) + (file.s[id] ?? 0))
  }
  const total = hitsByLine.size
  if (total === 0) return 100
  let covered = 0
  for (const hits of hitsByLine.values()) {
    if (hits > 0) covered += 1
  }
  return (covered / total) * 100
}

function branchPercent(file: FileCoverage): number {
  let total = 0
  let covered = 0
  for (const arms of Object.values(file.b)) {
    for (const hits of arms) {
      total += 1
      if (hits > 0) covered += 1
    }
  }
  if (total === 0) return 100
  return (covered / total) * 100
}

function pct(value: number): string {
  return value.toFixed(2)
}

const args = process.argv.slice(2)
const outPath = args.at(-1)
const coveragePaths = args.slice(0, -1)
if (outPath == null || coveragePaths.length === 0) {
  console.error('usage: checkAssistantCoverage.ts <coverage-final.json> [more.json ...] <out.md>')
  process.exit(2)
}

const merged = coveragePaths.map(load).reduce((acc, next) => merge(acc, next))
const rows: string[] = []
let failed = false
for (const suffix of required) {
  const match = Object.entries(merged).find(([file]) => file.endsWith(suffix))
  if (match == null) {
    failed = true
    rows.push(`| \`${suffix}\` | missing | missing |`)
    continue
  }
  const lines = linePercent(match[1])
  const branches = branchPercent(match[1])
  if (branches < 90) failed = true
  rows.push(`| \`${suffix}\` | ${pct(lines)} | ${pct(branches)} |`)
}

const table = [
  'Combined unit and MySQL coverage. Branch floor is 90%.',
  '',
  '| Module | Line % | Branch % |',
  '| --- | ---: | ---: |',
  ...rows,
  '',
].join('\n')

writeFileSync(outPath, `${table}\n`)
console.log('ASSISTANT_COVERAGE_BEGIN')
console.log(table)
console.log('ASSISTANT_COVERAGE_END')
if (failed) process.exit(1)
