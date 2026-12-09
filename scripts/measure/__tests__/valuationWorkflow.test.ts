import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const workflow = readFileSync(
  path.resolve(import.meta.dirname, '../../../.github/workflows/valuation.yml'),
  'utf8',
)
const publisher = readFileSync(
  path.resolve(import.meta.dirname, '../publishValuationHistory.sh'),
  'utf8',
)

const ACTION_SHAS = [
  'fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09',
  'a0853c24544627f65ddf259abe73b1d18a591444',
  'fc06bc1257f339d1d5d8b3a19a8cae5388b55320',
  'ea165f8d65b6e75b540449e92b4886f43607fa02',
  'd3f86a106a0bac45b974a628896c90dbdf5c8093',
]

function job(name: string): string {
  const start = workflow.search(new RegExp(`^  ${name}:`, 'm'))
  const rest = workflow.slice(start + 1)
  const next = rest.search(/^ {2}[a-z]/m)
  return workflow.slice(start, next === -1 ? undefined : start + 1 + next)
}

describe('QVR-248-AC3', () => {
  it('keeps the schedule, the branch guard, and GITHUB_TOKEN', () => {
    expect(workflow).toContain("cron: '0 9 * * 1'")
    expect(workflow).toContain('workflow_dispatch:')
    expect(workflow).not.toContain('pull_request')
    expect(workflow).not.toContain('pull_request_target')
    expect(workflow).not.toContain('workflow_run')
    expect(workflow.slice(0, workflow.indexOf('jobs:'))).toContain('contents: read')
    expect(workflow.match(/contents: write/g)).toHaveLength(1)
    const publish = job('publish')
    expect(publish).toContain('contents: write')
    expect(publish).not.toMatch(
      /permissions:[\s\S]*?(actions|id-token|checks|pull-requests|issues):/,
    )
    expect(publish.indexOf('Refuse unless this run is the default branch')).toBeLessThan(
      publish.indexOf('actions/checkout'),
    )
    expect(publisher).toContain('git push origin HEAD:refs/heads/chore/valuation-history')
    expect(workflow).toContain('publishValuationHistory.sh')
    expect(workflow).not.toContain('git push')
    expect(workflow).not.toContain('--force')
    expect(publisher).not.toContain('--force')
    expect(workflow).not.toContain('ubuntu-latest')
    expect(workflow.match(/runs-on: ubuntu-24.04/g)?.length).toBe(3)
    const measure = job('measure')
    expect(measure).toContain('fetch-depth: 0')
    expect(measure).toContain('persist-credentials: false')
    expect(measure).toContain('node-version: 24.22.3')
    const uses = [...workflow.matchAll(/uses: \S+/g)].map((match) => match[0])
    expect(uses.length).toBeGreaterThan(0)
    for (const use of uses) expect(ACTION_SHAS.some((sha) => use.includes(sha))).toBe(true)
    expect(workflow.match(/\$GITHUB_REF" != "refs\/heads\/\$\{DEFAULT_BRANCH\}"/g)?.length).toBe(2)
    expect(workflow.match(/github\.event\.repository\.default_branch \|\| 'master'/g)?.length).toBe(
      4,
    )
    expect(workflow).toContain('github.event.repository.default_branch')
    const guard = job('guard')
    expect(guard).toContain('GITHUB_TOKEN: ${{ github.token }}')
    expect(guard).toContain('http.extraheader')
    expect(guard).toContain('AUTHORIZATION: basic')
    expect(guard).toContain("printf 'x-access-token:%s'")
    expect(guard).toContain('::add-mask::')
    expect(guard).not.toContain('bearer')
    expect(guard).not.toContain('echo "$auth"')
    expect(guard).not.toContain('echo "$GITHUB_TOKEN"')
    expect(measure).not.toContain('persist-credentials: true')
    expect(publish.indexOf('pnpm install --frozen-lockfile')).toBeLessThan(
      publish.indexOf('ref: chore/valuation-history'),
    )
    expect(publish.indexOf('publishValuationHistory.sh')).toBeLessThan(
      publish.indexOf('writeJobSummary.ts'),
    )
    expect(measure).toContain('Valuation run ${{ github.run_id }}')
    expect(workflow).not.toContain('git branch')
    expect(workflow).not.toContain('--abbrev-ref')
    expect(publisher).toContain('GITHUB_REF')
    expect(publisher).not.toContain('git branch')
    expect(publisher).not.toContain('--abbrev-ref')
    expect(workflow).toContain('GITHUB_TOKEN')
    expect(workflow).not.toMatch(/secrets\.|GH_PAT|GITHUB_PAT/)
    expect(workflow).not.toMatch(/^\s*token:/m)
    expect(publisher).not.toMatch(/secrets\.|GH_PAT/)
  })
})

describe('QVR-248-AC7', () => {
  it('does not open an issue, a pull request, or a chat message', () => {
    const text = `${workflow}\n${publisher}`
    for (const banned of ['issues:', 'pull-requests:', 'gh issue', 'gh pr', 'slack']) {
      expect(text).not.toContain(banned)
    }
  })
})
