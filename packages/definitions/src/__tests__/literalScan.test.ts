import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const repoRoot = resolve(__dirname, '../../../..')
const scannedRoots = ['apps/api/src', 'apps/web/src', 'packages/api-client/src']

/** Rule values that live only in this package. A copy elsewhere drifts. */
const LITERAL_CLASSES: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  { name: 'excluded invoice status pair', pattern: /'draft',\s*'canceled'|'canceled',\s*'draft'/ },
  { name: 'excluded status bind', pattern: /NOT IN \(:\.\.\.excludedStatuses\)/ },
  { name: 'hearing-aid type code', pattern: /['"`]HAID['"`]/ },
  { name: 'sale window', pattern: /DATE_ADD\([^)]*INTERVAL \? DAY\)/ },
  {
    name: 'testing appointment',
    pattern: /quiver_appointment_type_key (NOT )?IN \(\?\)|quiverAppointmentTypeKey IN \(:/,
  },
  {
    name: 'countable invoice predicate',
    pattern: /deactivated_at IS NULL AND \([^)]*status NOT IN \(/,
  },
  {
    name: 'draft invoice equality',
    pattern: /status = (?::draftStatus|'draft')/,
  },
  {
    name: 'canceled-only exclusion',
    pattern: /NOT IN \('canceled'\)/,
  },
]

function sourceFiles(dir: string): string[] {
  const files: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === '__tests__') continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) files.push(...sourceFiles(path))
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) files.push(path)
  }
  return files
}

describe('definition literals', () => {
  it('appear only in @quiver/definitions', () => {
    const hits: string[] = []
    for (const root of scannedRoots) {
      for (const file of sourceFiles(join(repoRoot, root))) {
        const text = readFileSync(file, 'utf8')
        const inMetrics = file.includes(join('services', 'metrics'))
        for (const { name, pattern } of LITERAL_CLASSES) {
          if (
            (name === 'countable invoice predicate' ||
              name === 'draft invoice equality' ||
              name === 'canceled-only exclusion') &&
            inMetrics
          ) {
            continue
          }
          if (pattern.test(text)) hits.push(`${relative(repoRoot, file)}: ${name}`)
        }
      }
    }
    expect(hits).toEqual([])
  })
})
