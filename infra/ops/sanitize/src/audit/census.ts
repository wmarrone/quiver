import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sha256Hex } from '../map/loadMap.js'

export interface CensusInfo {
  edition: string
  sha256: string
  populations: Record<string, number>
}

export function censusEdition(provenance: string): string {
  const line = provenance
    .split('\n')
    .map((row) => row.trim())
    .find((row) => row.startsWith('Edition:'))
  const body = line === undefined ? '' : line.slice('Edition:'.length).trim()
  const edition = body.split('. ')[0]?.trim() ?? ''
  if (edition.length === 0) throw new Error('census provenance has no edition')
  return edition.slice(0, 200)
}

export function censusFromText(provenance: string, zipBytes: Buffer): CensusInfo {
  const edition = censusEdition(provenance)
  const parsed: unknown = JSON.parse(zipBytes.toString('utf8'))
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('census table is not an object')
  }
  const populations: Record<string, number> = {}
  for (const [key, value] of Object.entries(parsed)) {
    if (!/^\d{3}$/.test(key) || typeof value !== 'number')
      throw new Error('census table has a bad row')
    populations[key] = value
  }
  return { edition, sha256: sha256Hex(zipBytes), populations }
}

export function readCensusDir(dir: string): CensusInfo {
  const zipBytes = readFileSync(join(dir, 'zip3-population.json'))
  const provenance = readFileSync(join(dir, 'PROVENANCE.md'), 'utf8')
  return censusFromText(provenance, zipBytes)
}
