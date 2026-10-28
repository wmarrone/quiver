import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const CENSUS_EDITION = '2020 Census DHC Table P1 (DECENNIALDHC2020.P1)'
export const CENSUS_DOWNLOAD_DATE = '2026-10-28'

export const ZIP3_POPULATION_FILE = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../census/zip3-population.json',
)

export function sha256Hex(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function parseZip3Population(jsonText: string): Record<string, number> {
  const parsed: unknown = JSON.parse(jsonText)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('zip3 population table must be an object')
  }
  const table: Record<string, number> = {}
  for (const [key, value] of Object.entries(parsed)) {
    if (!/^\d{3}$/.test(key)) throw new Error('zip3 key must be three digits')
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
      throw new Error('zip3 population must be a non-negative integer')
    }
    table[key] = value
  }
  return table
}

export function loadZip3Population(path = ZIP3_POPULATION_FILE): {
  table: Record<string, number>
  sha256: string
} {
  const bytes = readFileSync(path)
  return { table: parseZip3Population(bytes.toString('utf8')), sha256: sha256Hex(bytes) }
}

export function assertZip3Sha(bytes: Buffer | string, expected: string): void {
  const actual = sha256Hex(bytes)
  if (actual !== expected) throw new Error('zip3-population.json SHA-256 mismatch')
}
