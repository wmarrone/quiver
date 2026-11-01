import { assertDetermined } from '../map/loadMap.js'

export function assertExpertGate(input: {
  smoke: string
  mapVersion: number
  mapSha256: string
  determinationPath: string
  source: 'local' | 'prod-clone'
}): void {
  if (input.smoke !== 'pass') throw new Error('pack refused because smoke is not pass')
  assertDetermined(input.mapSha256, input.mapVersion, input.determinationPath, input.source)
}
