import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** A signed stand-in. The checked-in version 6 row stays a draft until Mark signs it. */
export function signedDetermination(mapSha256: string, mapVersion: number): string {
  const path = join(mkdtempSync(join(tmpdir(), 'sanitize-signed-')), 'expert-determination.yaml')
  writeFileSync(
    path,
    [
      'determinations:',
      `  - map_version: ${mapVersion}`,
      `    map_sha256: "${mapSha256}"`,
      '    date: 2026-10-31',
      '    determiner: Mark',
      '    role: privacy officer',
      '    rationale: "Fixture signature so a pack test can run while the checked-in row is still a draft."',
      '',
    ].join('\n'),
  )
  return path
}
