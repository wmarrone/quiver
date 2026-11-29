import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type * as TransformLocalModule from '../local/transformLocal.js'

// The runbook is the one operator procedure (QVR-121 D). These tests keep it honest: every command
// it shows is in the pinned form, every environment name the commands read is documented, and
// neither copy leaks an identifier or a literal secret.
vi.mock('../start.js', async (original) => ({
  ...(await original<object>()),
  startRun: vi.fn(async () => ({ runId: '20261028-abcd1234', taskArn: 'task' })),
}))
vi.mock('../operator/runStatus.js', () => ({
  runStatus: vi.fn(async () => ({
    run_id: '20261028-abcd1234',
    task: 'running',
    started: true,
    outcome: null,
    progress: null,
  })),
}))
vi.mock('../operator/runStop.js', () => ({ stopRun: vi.fn(async () => ({ taskArn: 'task' })) }))
vi.mock('../restore/restorePack.js', () => ({ restorePack: vi.fn(async () => undefined) }))
vi.mock('mysql2/promise', () => ({
  default: {
    createConnection: async () => ({
      query: async () => [[{ id: 1 }]],
      end: async () => undefined,
    }),
  },
}))
vi.mock('../fetch/fetchPack.js', async (original) => ({
  ...(await original<object>()),
  fetchPack: vi.fn(async () => ({ packPath: 'p', manifestPath: 'm', sha256: 'a'.repeat(64) })),
}))
vi.mock('../connectMysql.js', async (original) => ({
  ...(await original<object>()),
  connectMysql: vi.fn(),
}))
vi.mock('../isolate/preflight.js', async (original) => ({
  ...(await original<object>()),
  readMysqldumpVersion: vi.fn(async () => 'mysqldump  Ver 8.0.39'),
}))
vi.mock('../local/transformLocal.js', async (original) => {
  const actual = await original<typeof TransformLocalModule>()
  const fixtures = await import('../pipelineFixture.js')
  return {
    ...actual,
    // The real local transform reads its own environment names. Only the database, the dump, and
    // the files it reads are faked, so those reads happen for real.
    transformLocal: (
      argv: readonly string[],
      env: Readonly<Record<string, string | undefined>>,
      deps: never,
    ) => {
      const paths = fixtures.writeFixtureDir()
      return actual.transformLocal(argv, env, {
        ...(deps as object),
        connect: async () => ({
          host: '127.0.0.1',
          query: async (
            sql: string,
            params?: readonly unknown[],
          ): Promise<[unknown[], unknown]> => {
            if (sql.includes('@@aurora_server_id')) {
              throw Object.assign(new Error('Unknown system variable'), { errno: 1193 })
            }
            if (sql.includes('@@hostname')) {
              return [
                [{ hostname: 'laptop', version_comment: 'MySQL Community', version: '8.0.39' }],
                [],
              ]
            }
            return [fixtures.rowsFor(sql, params ?? [], 'server-1'), []]
          },
          streamQuery: async function* streamQuery() {},
        }),
        mapPath: paths.mapPath,
        determinationPath: paths.determinationPath,
        populations: { '000': 100 },
        documents: {
          migrations: { head: '1700000000000', names: ['Fixture1700000000000'] },
          columns: { tables: {} },
          commit: null,
        },
        spawnDump: () => Readable.from(['CREATE TABLE t (id INT);\n']),
      } as never)
    },
  }
})

import { main } from '../cli.js'

const root = new URL('../../../../..', import.meta.url)

function read(rel: string): string {
  return readFileSync(new URL(rel, root), 'utf8')
}

const SOURCE = 'docs/sanitized-data-operations.md'
const COPY = 'apps/api/content/operator-docs/sanitized-data-operations.md'
const PIN = 'pnpm --filter @quiver/sanitize exec node ./dist/cli.js'

function commandLines(doc: string): string[] {
  const blocks = [...doc.matchAll(/```sh\n([\s\S]*?)```/g)].map((match) => match[1] ?? '')
  return blocks.flatMap((block) => block.split('\n')).map((line) => line.trim())
}

describe('sanitized-data-operations runbook (QVR-121 D)', () => {
  const runbook = read(SOURCE)

  it('is copied byte for byte into the in-app operator docs (pnpm updocs)', () => {
    expect(read(COPY)).toBe(runbook)
  })

  it('shows every command in the pinned form', () => {
    const lines = commandLines(runbook)
    const exact = ['start', 'restore', 'transform --local --pack-out ./sanitize-local-out']
    const prefixed = [
      'start --stop-after probe',
      'fetch --run',
      'status --run',
      'stop --run',
      'restore --verify-only',
      'restore --dev-operator',
    ]
    for (const command of exact) {
      expect(lines, command).toContain(`${PIN} ${command}`)
    }
    for (const command of prefixed) {
      expect(
        lines.some((line) => line.startsWith(`${PIN} ${command}`)),
        command,
      ).toBe(true)
    }
    expect(lines.filter((line) => line.startsWith('quiver-sanitize'))).toEqual([])
    expect(lines).toContain('pnpm --filter @quiver/sanitize build')
    for (const heading of [
      '### Image build',
      '### Operator trust',
      '### Staged start',
      '### Image tags',
    ]) {
      expect(runbook, heading).toContain(heading)
    }
    expect(runbook).toContain('linux/amd64')
    expect(runbook).toContain('operator_trust_role_arns')
    expect(runbook).not.toContain('reaper_schedule_state')
    expect(runbook).toContain('tf:sync-sanitize-digest')
    expect(runbook).toContain('immutable')
  })

  it('has a watching section with the three checks and no fixed quiet threshold (BH256R-4)', () => {
    const start = runbook.indexOf('## Watching a run')
    expect(start).toBeGreaterThan(-1)
    const rest = runbook.slice(start + 1)
    const section = runbook.slice(start, start + 1 + (rest.indexOf('\n## ') + 1 || rest.length))
    expect(section).toContain('no fixed quiet threshold')
    // Three checks, named: status, the task log, and the database metrics.
    expect(section).toMatch(/\*\*`status`\.\*\*/)
    expect(section).toMatch(/\*\*The task log\.\*\*/)
    expect(section).toMatch(/\*\*Database metrics\.\*\*/)
    for (const metric of ['DML throughput', 'commit latency', 'active statements']) {
      expect(section, metric).toContain(metric)
    }
    // No number of minutes or seconds is offered as a point at which to stop.
    expect(section).not.toMatch(/\b\d+\s*(?:minutes?|mins?|seconds?|hours?)\b/i)
  })

  it('lists the audit log group among the start variables', () => {
    const table = runbook.slice(
      runbook.indexOf('## Step 6 and the first start'),
      runbook.indexOf('The command prints a run id'),
    )
    expect(table).toContain('| `SANITIZE_AUDIT_LOG_GROUP`')
    expect(table).toContain('tf:sanitize-env')
  })

  it('runs the integration suite with a file filter and no -- separator', () => {
    expect(commandLines(runbook)).toContain(
      'pnpm --filter @quiver/sanitize test:integration realSchema',
    )
    expect(runbook).not.toMatch(/test:integration\s+--/)
  })

  it('documents every SANITIZE_ and DB_ name the runbook commands read', async () => {
    const recorded = new Set<string>()
    const real = process.env
    const defaults: Record<string, string | undefined> = {
      SANITIZE_DB_HOST: '127.0.0.1',
      SANITIZE_RESTORE_HOST: '127.0.0.1',
      SANITIZE_DATABASE: 'scratch_local',
      SANITIZE_DB_PORT: '3306',
      SANITIZE_LOCAL_PEPPER: 'p'.repeat(32),
      DB_SSL_CA_PATH: undefined,
    }
    process.env = new Proxy(real, {
      get(target, key) {
        if (typeof key === 'string' && /^(SANITIZE_|DB_)/.test(key)) {
          recorded.add(key)
          return key in defaults ? defaults[key] : 'x'
        }
        return Reflect.get(target, key) as unknown
      },
    })
    const out = mkdtempSync(join(tmpdir(), 'runbook-env-'))
    try {
      const fetchArgs = ['--run', '20261028-abcd1234', '--purpose', 'QA walk', '--out', out]
      await main(['start'])
      await main(['start', '--stop-after', 'probe'])
      await main(['fetch', ...fetchArgs])
      await main(['status', '--run', '20261028-abcd1234'])
      await main(['stop', '--run', '20261028-abcd1234'])
      await main(['restore', '--verify-only'])
      await main(['restore'])
      await main(['restore', '--dev-operator', 'operator@example.invalid'])
      await main(['transform', '--local', '--pack-out', join(out, 'local')])
    } finally {
      process.env = real
    }
    expect(recorded.size).toBeGreaterThan(10)
    const missing = [...recorded].filter((name) => !runbook.includes(name))
    expect(missing).toEqual([])
  })
})

const HYGIENE: [string, RegExp][] = [
  ['a 12-digit account id', /\b\d{12}\b/],
  ['a key id', /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i],
  ['an ARN', /arn:aws/],
  ['a platform domain', /arrowaud\.io|arwaud\.com|amazonaws\.com/i],
  // A pepper or password is an assignment from a prompt, a generator, or a placeholder, never a value.
  ['a literal pepper or password', /SANITIZE_(?:LOCAL_PEPPER|DB_PASSWORD)=(?!["']?[<$])\S/],
]

describe.each([SOURCE, COPY])('runbook hygiene in %s (BH121P-6)', (file) => {
  const text = read(file)

  it.each(HYGIENE)('contains no %s', (_label, pattern) => {
    expect(text).not.toMatch(pattern)
  })

  it('has a working hygiene pattern for a literal password', () => {
    const [, pattern] = HYGIENE[4] as [string, RegExp]
    expect(pattern.test('export SANITIZE_DB_PASSWORD=hunter2')).toBe(true)
    expect(pattern.test('export SANITIZE_LOCAL_PEPPER="$(openssl rand -hex 32)"')).toBe(false)
    expect(pattern.test('SANITIZE_DB_PASSWORD=<your password>')).toBe(false)
  })
})

afterAll(() => {
  vi.restoreAllMocks()
})
