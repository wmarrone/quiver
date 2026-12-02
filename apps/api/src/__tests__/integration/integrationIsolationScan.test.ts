import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(__dirname, '../../../../..')

type ScanModule = {
  isolationViolations: (files: readonly { path: string; text: string }[]) => string[]
  repoIsolationViolations: (root: string) => string[]
}

async function loadScan(): Promise<ScanModule> {
  return import(
    pathToFileURL(path.join(repoRoot, 'tests/integration/integrationIsolationScan.ts')).href
  )
}

describe('integration isolation scan', () => {
  it('flags server-scoped calls that do not use DB_NAME', async () => {
    const { isolationViolations } = await loadScan()
    const violations = isolationViolations([
      { path: 'a.ts', text: 'query("GET_LOCK(\'fixed\', 10)")' },
      { path: 'b.ts', text: "query(\"CREATE USER 'bob'@'%'\")" },
      { path: 'c.ts', text: 'query("GRANT ALL ON *.* TO \'bob\'")' },
      { path: 'd.ts', text: 'query("SET GLOBAL max_connections = 10")' },
      { path: 'e.ts', text: 'srv.listen(3000)' },
    ])
    expect(violations).toEqual([
      'a.ts: GET_LOCK does not build its name from DB_NAME',
      'c.ts: GRANT does not build its name from DB_NAME',
      'd.ts: SET_GLOBAL does not build its name from DB_NAME',
      'e.ts: listen() on a non-zero port',
      'b.ts: CREATE USER does not build its name from DB_NAME',
    ])
  })

  it('allows names built from DB_NAME and listen(0)', async () => {
    const { isolationViolations } = await loadScan()
    const violations = isolationViolations([
      {
        path: 'lock.ts',
        text: 'const lockName = `quiver_assistant_settings_${process.env.DB_NAME}`\nquery("SELECT GET_LOCK(?, ?)", [lockName])',
      },
      {
        path: 'user.ts',
        text: "query(`CREATE USER 'u_${process.env.DB_NAME}'@'%'`)",
      },
      {
        path: 'grant.ts',
        text: "const database = process.env.DB_NAME\nquery(`GRANT DELETE ON \\`${database}\\`.t TO 'u'@'%'`)",
      },
      { path: 'port.ts', text: "srv.listen(0, '127.0.0.1', resolve)" },
    ])
    expect(violations).toEqual([])
  })

  it('allows consent-purge CREATE USER only in the listed purge tests', async () => {
    const { isolationViolations } = await loadScan()
    const consent = {
      path: 'tests/integration/questionnaires/consent.api.integration.test.ts',
      text: "query(`CREATE USER 'fixed'@'%' IDENTIFIED BY 'phrase'`)",
    }
    const signature = {
      path: 'tests/integration/questionnaires/signature.api.integration.test.ts',
      text: "query(`CREATE USER 'fixed'@'%' IDENTIFIED BY 'phrase'`)",
    }
    expect(isolationViolations([consent])).toEqual([])
    expect(isolationViolations([signature])).toEqual([])
    expect(isolationViolations([consent, signature])).toEqual([])
    expect(
      isolationViolations([
        consent,
        { path: 'other.ts', text: "query(\"CREATE USER 'other'@'%'\")" },
      ]),
    ).toEqual([
      'tests/integration/questionnaires/consent.api.integration.test.ts: CREATE USER does not build its name from DB_NAME',
      'other.ts: CREATE USER does not build its name from DB_NAME',
    ])
  })

  it('accepts the integration tree', async () => {
    const { repoIsolationViolations } = await loadScan()
    expect(repoIsolationViolations(repoRoot)).toEqual([])
  })
})
