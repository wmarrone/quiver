import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fixtureAddendumPin } from '../badValues/addendum.js'

/** A signed stand-in. The checked-in file has no map version 7 row until Mark signs one. */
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
      `    bad_value_addendum_sha256: "${fixtureAddendumPin()}"`,
      '',
    ].join('\n'),
  )
  return path
}
