import { BackupClient, ListRecoveryPointsByResourceCommand } from '@aws-sdk/client-backup'
import { fileURLToPath } from 'node:url'
import { mockClient } from 'aws-sdk-client-mock'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./runPipeline.js', () => ({ runPipeline: vi.fn(async () => undefined) }))
vi.mock('./start.js', () => ({
  startRun: vi.fn(async () => ({
    runId: '20261028-abcd1234',
    taskArn: 'arn:aws:ecs:us-east-2:1:task/sanitize/abc',
  })),
}))
vi.mock('./operator/runStatus.js', () => ({
  runStatus: vi.fn(async () => ({
    run_id: '20261028-abcd1234',
    task: 'running',
    started: true,
    outcome: null,
    progress: { phase: 'remap', table: 'cdr_patient', age_s: 3 },
  })),
}))
vi.mock('./operator/runStop.js', () => ({
  stopRun: vi.fn(async () => ({ taskArn: 'arn:aws:ecs:us-east-2:1:task/sanitize/abc' })),
}))
vi.mock('./isolate/reaper.js', () => ({ reapExpiredClones: vi.fn(async () => []) }))
vi.mock('./isolate/taskMatch.js', () => ({ listRunTasks: vi.fn(async () => []) }))
vi.mock('./local/transformLocal.js', async (original) => ({
  ...(await original<object>()),
  transformLocal: vi.fn(async () => undefined),
}))
vi.mock('./restore/restorePack.js', () => ({ restorePack: vi.fn(async () => undefined) }))
const { devConnEnd } = vi.hoisted(() => ({ devConnEnd: vi.fn(async () => undefined) }))

vi.mock('mysql2/promise', () => ({
  default: {
    createConnection: async () => ({ query: async () => [[{ id: 1 }]], end: devConnEnd }),
  },
}))
vi.mock('./fetch/fetchPack.js', async (original) => ({
  ...(await original<object>()),
  fetchPack: vi.fn(async () => ({ packPath: 'p', manifestPath: 'm', sha256: 'a'.repeat(64) })),
}))
vi.mock('./connectMysql.js', () => ({
  connectMysql: vi.fn(async () => ({
    host: 'h',
    query: async () => [[], []],
    streamQuery: async function* s() {},
  })),
  mysqlTlsOptions: () => undefined,
}))
vi.mock('./isolate/preflight.js', () => ({
  readMysqldumpVersion: vi.fn(async () => 'mysqldump  Ver 8.0.39'),
}))

import { main, reportCommandFailure } from './cli.js'
import { reapExpiredClones } from './isolate/reaper.js'
import { fetchPack } from './fetch/fetchPack.js'
import { runStatus } from './operator/runStatus.js'
import { stopRun } from './operator/runStop.js'
import { transformLocal } from './local/transformLocal.js'
import { restorePack } from './restore/restorePack.js'
import { fixedGatePaths } from './map/gatePaths.js'
import { runPipeline } from './runPipeline.js'
import { startRun } from './start.js'

const env = {
  SANITIZE_ECS_CLUSTER: 'quiver-sanitize',
  SANITIZE_TASK_DEFINITION: 'quiver-sanitize',
  SANITIZE_SUBNETS: 'subnet-a',
  SANITIZE_SECURITY_GROUPS: 'sg-a',
  SANITIZE_OPERATOR_ARN: 'arn:aws:iam::1:role/sanitize-operator',
  SANITIZE_AUDIT_LOG_GROUP: 'audit-group',
  SANITIZE_PEPPER_SECRET_ID: 'pepper',
  SANITIZE_CLONE_SG: 'sg',
  SANITIZE_SUBNET_GROUP: 'subnets',
  SANITIZE_BUCKET: 'packs',
  SANITIZE_KMS_KEY_ID: 'alias/central',
  SANITIZE_COMMIT: 'b'.repeat(40),
  SANITIZE_CENSUS_EDITION: '2020 Census',
  SANITIZE_CENSUS_SHA256: 'c'.repeat(64),
  SANITIZE_DATABASE: 'quiver_sanitize',
  SANITIZE_DB_USER: 'sanitize',
  SANITIZE_RUN_ID: '20261028-abcd1234',
  SANITIZE_PACK_PATH: 'pack.sql.gz',
  SANITIZE_MANIFEST_PATH: 'manifest.json',
  SANITIZE_RESTORE_HOST: '127.0.0.1',
  SANITIZE_DB_PASSWORD: 'root',
}

describe('cli (QVR-20-AC16)', () => {
  beforeEach(() => {
    for (const [key, value] of Object.entries(env)) process.env[key] = value
  })

  it('exports the commands and refuses an unknown one', async () => {
    await main(['start'])
    await main(['start', '--stop-after', 'probe'])
    await main(['run', '--stop-after', 'probe'])
    const backup = mockClient(BackupClient)
    backup
      .on(ListRecoveryPointsByResourceCommand)
      .resolvesOnce({ RecoveryPoints: [{ RecoveryPointArn: 'rp' }] })
      .resolvesOnce({ RecoveryPoints: [], NextToken: 'more' })
      .resolvesOnce({ RecoveryPoints: [] })
      .rejectsOnce(new Error('denied'))
    await main(['reap'])
    const reapOptions = vi.mocked(reapExpiredClones).mock.calls.at(-1)?.[2]
    expect(reapOptions?.tasks).toEqual([])
    expect(reapOptions?.audit).toBeTypeOf('object')
    expect(reapOptions?.stopTask).toBeTypeOf('function')
    expect(reapOptions?.passId).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(reapOptions?.passId).not.toMatch(/[:*]/)
    expect(reapOptions?.config).toBeUndefined()
    const points = reapOptions?.recoveryPoints
    expect(points).toBeTypeOf('function')
    const arn = 'arn:aws:rds:us-east-2:000000000000:cluster:quiver-sanitize-20261028-abcd1234'
    expect(await points?.(arn)).toBe(1)
    expect(await points?.(arn)).toBe(1)
    expect(await points?.(arn)).toBe(0)
    expect(await points?.(arn)).toBe('failed')
    await main(['restore', '--print-report'])
    expect(vi.mocked(restorePack).mock.calls.at(-1)?.[0]).toMatchObject({ printReport: true })
    await main(['restore', '--verify-only'])
    await main(['restore', '--dev-operator', 'operator@example.invalid'])
    await main([
      'fetch',
      '--run',
      '20261028-abcd1234',
      '--purpose',
      'QA walk of the audiology report',
      '--out',
      'packs-out',
    ])
    await expect(main(['resume'])).rejects.toThrow(/command must be/)
    await expect(main(['nope'])).rejects.toThrow(/command must be/)
    await expect(main([])).rejects.toThrow(/command must be/)
    await expect(main(['run', '--stop-after', 'later'])).rejects.toThrow(/stop-after/)
    await main(['run'])
    await main(['run', '--stop-after'])
    await main(['run', '--stop-after', 'gate'])
    await main(['run', '--stop-after', 'coverage'])
    await main(['run', '--stop-after', 'preflight'])
    await main(['restore'])
    await expect(main(['fetch', '--run', '20261028-abcd1234', '--out', 'o'])).rejects.toThrow(
      /--purpose/,
    )
    await expect(main(['fetch', '--purpose', 'x', '--out', 'o'])).rejects.toThrow(/--run/)
    await expect(
      main(['fetch', '--run', 'r', '--purpose', 'x', '--out', '--other']),
    ).rejects.toThrow(/--out/)
    delete process.env.SANITIZE_ECS_CLUSTER
    await expect(main(['start'])).rejects.toThrow(/missing SANITIZE_ECS_CLUSTER/)
    expect(vi.mocked(runPipeline)).toHaveBeenCalled()
    const devRestore = vi
      .mocked(restorePack)
      .mock.calls.map((call) => call[0])
      .find((call) => call.devOperatorEmail === 'operator@example.invalid')
    expect(devRestore?.conn?.host).toBe('127.0.0.1')
    expect(devRestore?.mysql?.host).toBe('127.0.0.1')
    expect(devRestore?.mysql?.database).toBe('quiver_sanitize')
    expect(vi.mocked(fetchPack)).toHaveBeenCalledWith(
      expect.objectContaining({ bucket: 'packs' }),
      {
        runId: '20261028-abcd1234',
        purpose: 'QA walk of the audiology report',
        outDir: 'packs-out',
      },
    )
    expect(vi.mocked(startRun)).toHaveBeenCalledWith(
      expect.objectContaining({ command: ['run', '--stop-after', 'probe'] }),
    )
  })

  it('refuses a cloud run pointed at another map or determination file (BH190I-7)', async () => {
    vi.mocked(runPipeline).mockClear()
    process.env.SANITIZE_MAP_PATH = 'other-map.yaml'
    await expect(main(['run'])).rejects.toThrow(/SANITIZE_MAP_PATH/)
    delete process.env.SANITIZE_MAP_PATH
    process.env.SANITIZE_DETERMINATION_PATH = 'other-determination.yaml'
    await expect(main(['run'])).rejects.toThrow(/SANITIZE_DETERMINATION_PATH/)
    delete process.env.SANITIZE_DETERMINATION_PATH
    expect(vi.mocked(runPipeline)).not.toHaveBeenCalled()

    const fixed = fixedGatePaths(fileURLToPath(new URL('..', import.meta.url)))
    process.env.SANITIZE_MAP_PATH = fixed.mapPath
    process.env.SANITIZE_DETERMINATION_PATH = fixed.determinationPath
    await main(['run'])
    delete process.env.SANITIZE_MAP_PATH
    delete process.env.SANITIZE_DETERMINATION_PATH
    expect(vi.mocked(runPipeline).mock.calls.at(-1)?.[0]).toMatchObject(fixed)
  })

  it('routes transform --local to local mode and refuses transform without it (QVR-121 A2, A7)', async () => {
    await expect(main(['transform'])).rejects.toThrow(/transform requires --local/)
    vi.mocked(transformLocal).mockClear()
    await main(['transform', '--local', '--pack-out', 'out'])
    expect(vi.mocked(transformLocal)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(transformLocal).mock.calls[0]?.[0]).toEqual(['--local', '--pack-out', 'out'])
    const lines: string[] = []
    const out = process.stdout.write
    process.stdout.write = ((chunk: string | Uint8Array) => {
      lines.push(String(chunk))
      return true
    }) as typeof process.stdout.write
    try {
      await main(['--help'])
      await main(['transform', '--help'])
    } finally {
      process.stdout.write = out
    }
    expect(lines).toHaveLength(2)
    for (const line of lines) {
      expect(line).toContain(
        'local mode is for synthetic data only; never load a prod copy into it',
      )
      expect(line).toContain('transform --local')
    }
    expect(vi.mocked(transformLocal)).toHaveBeenCalledTimes(1)
  })

  it('refuses a bad port and a dev-operator with no email (QVR-121 C2, C7)', async () => {
    for (const bad of ['', 'abc', '0', '70000', '33 06']) {
      process.env.SANITIZE_DB_PORT = bad
      const attempt = main(['restore'])
      if (bad === '') await attempt
      else await expect(attempt).rejects.toThrow(/SANITIZE_DB_PORT/)
    }
    process.env.SANITIZE_DB_PORT = '3307'
    await main(['restore'])
    expect(vi.mocked(restorePack).mock.calls.at(-1)?.[0].mysql?.port).toBe(3307)
    delete process.env.SANITIZE_DB_PORT
    for (const argv of [
      ['restore', '--dev-operator'],
      ['restore', '--dev-operator', '--other'],
      ['restore', '--dev-operator', 'not-an-email'],
    ]) {
      await expect(main(argv)).rejects.toThrow(/--dev-operator requires an email/)
    }
  })

  it('refuses database quiver and a remote host unless the flag is set', async () => {
    process.env.SANITIZE_DATABASE = 'quiver'
    await expect(main(['restore'])).rejects.toThrow(/protected database/)
    await main(['restore', '--verify-only'])
    process.env.SANITIZE_DATABASE = 'quiver_dev'
    process.env.SANITIZE_RESTORE_HOST = 'db.internal.example'
    await expect(main(['restore'])).rejects.toThrow(/non-local host/)
    await main(['restore', '--allow-remote-host'])
    process.env.SANITIZE_DATABASE = 'quiver_sanitize'
    process.env.SANITIZE_RESTORE_HOST = '127.0.0.1'
  })

  it('closes the dev connection after restore succeeds or fails', async () => {
    devConnEnd.mockClear()
    await main(['restore', '--dev-operator', 'operator@example.invalid'])
    expect(devConnEnd).toHaveBeenCalledTimes(1)
    vi.mocked(restorePack).mockRejectedValueOnce(new Error('import failed'))
    await expect(main(['restore', '--dev-operator', 'operator@example.invalid'])).rejects.toThrow(
      /import failed/,
    )
    expect(devConnEnd).toHaveBeenCalledTimes(2)
  })

  it('formats a command failure without writing the error message', () => {
    const email = 'patient@example.com'
    const stdout: string[] = []
    const stderr: string[] = []
    const out = process.stdout.write
    const err = process.stderr.write
    process.stdout.write = ((chunk: string | Uint8Array) => {
      stdout.push(String(chunk))
      return true
    }) as typeof process.stdout.write
    process.stderr.write = ((chunk: string | Uint8Array) => {
      stderr.push(String(chunk))
      return true
    }) as typeof process.stderr.write
    const previous = process.exitCode
    try {
      reportCommandFailure(new Error(`failed for ${email}`))
    } finally {
      process.stdout.write = out
      process.stderr.write = err
      process.exitCode = previous
    }
    expect(`${stdout.join('')}${stderr.join('')}`).not.toContain(email)
    expect(stdout.join('')).toContain('sanitize command failed')
  })
})

describe('cli operator commands (QVR-256 slice 6)', () => {
  beforeEach(() => {
    for (const [key, value] of Object.entries(env)) process.env[key] = value
    vi.mocked(runStatus).mockClear()
    vi.mocked(stopRun).mockClear()
  })

  it('runs status and stop with the run id, the cluster and the audit group', async () => {
    await main(['status', '--run', '20261028-abcd1234'])
    expect(vi.mocked(runStatus).mock.calls[0]?.[0]).toMatchObject({
      cluster: 'quiver-sanitize',
      auditGroup: 'audit-group',
    })
    expect(vi.mocked(runStatus).mock.calls[0]?.[1]).toBe('20261028-abcd1234')
    await main(['stop', '--run', '20261028-abcd1234'])
    expect(vi.mocked(stopRun).mock.calls[0]?.[0]).toMatchObject({
      cluster: 'quiver-sanitize',
    })
    expect(vi.mocked(stopRun).mock.calls[0]?.[1]).toBe('20261028-abcd1234')
  })

  it('names the command in the missing-flag error, and does nothing without a run id', async () => {
    await expect(main(['status'])).rejects.toThrow(/status requires --run/)
    await expect(main(['stop'])).rejects.toThrow(/stop requires --run/)
    await expect(main(['stop', '--run', '--other'])).rejects.toThrow(/stop requires --run/)
    expect(vi.mocked(stopRun)).not.toHaveBeenCalled()
    expect(vi.mocked(runStatus)).not.toHaveBeenCalled()
  })

  it('needs the cluster and the audit group, and lists both commands in the usage', async () => {
    delete process.env.SANITIZE_ECS_CLUSTER
    await expect(main(['status', '--run', '20261028-abcd1234'])).rejects.toThrow(
      /missing SANITIZE_ECS_CLUSTER/,
    )
    process.env.SANITIZE_ECS_CLUSTER = 'quiver-sanitize'
    delete process.env.SANITIZE_AUDIT_LOG_GROUP
    await expect(main(['stop', '--run', '20261028-abcd1234'])).rejects.toThrow(
      /missing SANITIZE_AUDIT_LOG_GROUP/,
    )
    const chunks: string[] = []
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: string) => {
      chunks.push(chunk)
      return true
    }) as never)
    await main(['--help'])
    write.mockRestore()
    expect(chunks.join('')).toContain('status --run <id>')
    expect(chunks.join('')).toContain('stop --run <id>')
  })
})
