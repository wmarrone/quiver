import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

export function rollupZip3(csvText: string): Record<string, number> {
  const lines = csvText.split('\n')
  if (lines[0] !== 'ZCTA,population') throw new Error('unexpected census CSV header')
  const totals = new Map<string, number>()
  for (const line of lines.slice(1)) {
    if (line === '') continue
    const comma = line.indexOf(',')
    if (comma < 0) throw new Error('census CSV row has no comma')
    const zcta = line.slice(0, comma)
    const population = Number(line.slice(comma + 1))
    if (!/^\d{5}$/.test(zcta)) throw new Error('ZCTA must be 5 digits')
    if (!Number.isInteger(population) || population < 0) {
      throw new Error('population must be a non-negative integer')
    }
    const zip3 = zcta.slice(0, 3)
    totals.set(zip3, (totals.get(zip3) ?? 0) + population)
  }
  const table: Record<string, number> = {}
  for (const zip3 of [...totals.keys()].sort()) {
    const population = totals.get(zip3)
    if (population === undefined) throw new Error('missing ZIP3 total')
    table[zip3] = population
  }
  return table
}

export function zip3PopulationJson(table: Record<string, number>): string {
  return `${JSON.stringify(table, null, 2)}\n`
}

function sha256(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function main(): void {
  const csvPath = join(here, 'dhc-zcta-p1.csv')
  const jsonPath = join(here, 'zip3-population.json')
  const csvBytes = readFileSync(csvPath)
  const table = rollupZip3(csvBytes.toString('utf8'))
  const body = zip3PopulationJson(table)
  writeFileSync(jsonPath, body)
  process.stdout.write(`${sha256(csvBytes)} ${sha256(body)}\n`)
}

const entry = process.argv[1] ?? ''
if (entry.endsWith('buildZip3Table.ts') || entry.endsWith('buildZip3Table.js')) main()
