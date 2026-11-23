import { createHash } from 'node:crypto'
import { requireClassB } from '../badValues/classB.js'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { assertTableClasses, expandSafeEntries } from './expandSafe.js'
import {
  compositeRemapFormats,
  DeterminationFile,
  MapFile,
  type DeterminationFile as Determination,
  type MapEntry,
  type MapFile as LoadedMap,
} from './mapSchema.js'

export interface LoadedClassification {
  map: LoadedMap
  mapSha256: string
  bytes: Buffer
}

function where(entry: MapEntry): string {
  if (entry.column) return `${entry.table}.${entry.column}`
  if (entry.path) return `${entry.table}.${entry.path}`
  return entry.table
}

function fail(entry: MapEntry, message: string): never {
  throw new Error(`${where(entry)}: ${message}`)
}

function modifierCount(entry: MapEntry): number {
  return [entry.generalize, entry.guard, entry.rewrite].filter((value) => value !== undefined)
    .length
}

function bare(entry: MapEntry): boolean {
  return entry.column === undefined && entry.path === undefined
}

function tableEntryRules(entry: MapEntry): boolean {
  if (!bare(entry)) {
    if (entry.class !== undefined) fail(entry, 'class is only allowed on a table entry')
    return false
  }
  if (entry.class === undefined) fail(entry, 'a table entry needs class')
  if (entry.class === 'delete_rows' && entry.action !== 'delete_rows') {
    fail(entry, 'delete_rows class needs action delete_rows')
  }
  if (entry.class !== 'delete_rows' && entry.action !== 'keep') {
    fail(entry, 'safe and phi table entries use action keep')
  }
  const columnRule =
    entry.unmapped !== undefined ||
    entry.json_walk !== undefined ||
    entry.shape !== undefined ||
    entry.fake_format !== undefined ||
    entry.remap_format !== undefined ||
    entry.remap_domain !== undefined ||
    modifierCount(entry) > 0
  if (columnRule) fail(entry, 'a table entry cannot carry a column rule')
  return true
}

export function refineEntry(entry: MapEntry): void {
  if (tableEntryRules(entry)) return
  const hasColumn = entry.column !== undefined
  const hasPath = entry.path !== undefined
  if (hasColumn === hasPath) fail(entry, 'exactly one of column or path is required')
  if (entry.unmapped !== undefined && (entry.action !== 'keep' || !hasColumn)) {
    fail(entry, 'unmapped is only allowed on a keep column')
  }
  if (entry.json_walk !== undefined && (entry.action !== 'keep' || !hasColumn)) {
    fail(entry, 'json_walk is only allowed on a keep column')
  }
  if (modifierCount(entry) > 1) fail(entry, 'at most one of generalize, guard, or rewrite')
  if (modifierCount(entry) === 1 && entry.action !== 'keep') {
    fail(entry, 'generalize, guard, and rewrite are only allowed when action is keep')
  }
  const scrub = entry.action === 'scrub_fake'
  if (scrub !== (entry.fake_format !== undefined)) {
    fail(entry, 'fake_format is required exactly when action is scrub_fake')
  }
  const hasRemap = entry.remap_format !== undefined || entry.remap_domain !== undefined
  if (hasRemap && entry.action !== 'structural_remap') {
    fail(entry, 'remap_format and remap_domain are only allowed when action is structural_remap')
  }
  if (entry.shape !== undefined) {
    if (entry.action !== 'keep' || entry.path === undefined) {
      fail(entry, 'shape is only allowed on a keep path')
    }
    if (modifierCount(entry) > 0) {
      fail(entry, 'shape cannot combine with generalize, guard, or rewrite')
    }
  }
  if (entry.path !== undefined && entry.action === 'structural_remap') {
    const composite =
      entry.remap_format !== undefined && compositeRemapFormats.has(entry.remap_format)
    if (entry.remap_domain === undefined && !composite) {
      fail(entry, 'a structural_remap path needs remap_domain or a composite remap_format')
    }
  }
}

function rejectDuplicates(entries: MapEntry[]): void {
  const columns = new Set<string>()
  const paths = new Set<string>()
  for (const entry of entries) {
    if (entry.column !== undefined) {
      const key = `${entry.table}\u0000${entry.column}`
      if (columns.has(key)) fail(entry, 'duplicate table and column')
      columns.add(key)
    }
    if (entry.path !== undefined) {
      const key = `${entry.table}\u0000${entry.path}`
      if (paths.has(key)) fail(entry, 'duplicate table and path')
      paths.add(key)
    }
  }
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function loadMap(filePath: string): LoadedClassification {
  const bytes = readFileSync(filePath)
  return loadMapBytes(bytes)
}

export function loadMapBytes(bytes: Buffer): LoadedClassification {
  const parsed = MapFile.parse(parse(bytes.toString('utf8')))
  for (const entry of parsed.entries) refineEntry(entry)
  assertTableClasses(parsed)
  const entries = expandSafeEntries(parsed)
  for (const entry of entries) refineEntry(entry)
  rejectDuplicates(entries)
  return { map: { ...parsed, entries }, mapSha256: sha256Hex(bytes), bytes }
}

export function loadDetermination(filePath: string): Determination {
  const bytes = readFileSync(filePath)
  return DeterminationFile.parse(parse(bytes.toString('utf8')))
}

/**
 * Who may sign a determination, lowercased. The gate is fail-closed: a row signed by
 * any other name does not authorize a pack, even if its hash matches. Add a name here
 * only in a change the privacy officer reviews.
 */
export const ACCEPTED_DETERMINERS: readonly string[] = ['mark']

export function assertDetermined(
  mapSha256: string,
  mapVersion: number,
  filePath: string,
  source: 'local' | 'prod-clone' = 'prod-clone',
): void {
  const file = loadDetermination(filePath)
  const match = file.determinations.find(
    (row) => row.map_version === mapVersion && row.map_sha256 === mapSha256,
  )
  if (!match) {
    requireClassB('map_determination_mismatch')
    const expected = file.determinations.map((row) => row.map_sha256).join(', ')
    throw new Error(
      `map_sha256 ${mapSha256} for map_version ${mapVersion} has no determination entry (file has ${expected})`,
    )
  }
  const signer = match.determiner.trim().toLowerCase()
  if (signer === 'draft' && source === 'local') return
  if (signer.length === 0 || signer === 'draft') {
    throw new Error(`map_version ${mapVersion} determiner is not signed`)
  }
  if (!ACCEPTED_DETERMINERS.includes(signer)) {
    throw new Error(`map_version ${mapVersion} determiner is not an accepted signer`)
  }
}
