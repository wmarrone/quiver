import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export interface MysqlDefaults {
  path: string
  remove: () => void
}

/** A mode-0600 client defaults file. Callers pass `--defaults-extra-file` and never put the password on argv. */
export function mysqlDefaultsFile(password: string): MysqlDefaults {
  if (password.includes('\n') || password.includes('\r'))
    throw new Error('mysql password contains a newline')
  const dir = mkdtempSync(join(tmpdir(), 'sanitize-mysql-'))
  const path = join(dir, 'client.cnf')
  const escaped = password.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  writeFileSync(path, `[client]\npassword="${escaped}"\n`, { mode: 0o600 })
  chmodSync(path, 0o600)
  return { path, remove: () => rmSync(dir, { recursive: true, force: true }) }
}
