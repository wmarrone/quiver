import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadDetermination } from '../map/loadMap.js'

/**
 * Pin for the bad-value addendum. Stays null until Mark's own commit fills it
 * and the matching yaml record. No agent sets this. The pinned hash is of the
 * signed file that commit writes in place of this text.
 */
export const BAD_VALUE_ADDENDUM_SHA256: string | null = null

export function addendumFilePath(): string {
  return fileURLToPath(new URL('../../determination-addendum-bad-values.md', import.meta.url))
}

export function hashFile(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

/** Hash of the committed addendum. Tests pass this as a fixture pin. Production does not. */
export function fixtureAddendumPin(): string {
  return hashFile(addendumFilePath())
}

export interface AddendumCheck {
  source: 'local' | 'prod-clone'
  /** Omitted means the production constant. A test may pass a fixture pin. */
  pin?: string | null
  determinationPath: string
  mapVersion: number
  mapSha256: string
  addendumPath?: string
}

/**
 * Prod-clone preflight refuses until the pin, the file, and the yaml record agree.
 * Local source is unaffected.
 */
export function assertBadValueAddendum(input: AddendumCheck): void {
  if (input.source === 'local') return
  const pin = input.pin === undefined ? BAD_VALUE_ADDENDUM_SHA256 : input.pin
  if (pin === null) throw new Error('bad value addendum is not pinned')
  const path = input.addendumPath ?? addendumFilePath()
  let hash: string
  try {
    hash = hashFile(path)
  } catch {
    throw new Error('bad value addendum file is missing')
  }
  if (hash !== pin) throw new Error('bad value addendum hash differs')
  const file = loadDetermination(input.determinationPath)
  const match = file.determinations.find(
    (row) => row.map_version === input.mapVersion && row.map_sha256 === input.mapSha256,
  )
  if (match?.bad_value_addendum_sha256 !== pin) {
    throw new Error('bad value addendum record is missing')
  }
}

export function addendumBeside(determinationPath: string): string {
  return join(dirname(determinationPath), 'determination-addendum-bad-values.md')
}
