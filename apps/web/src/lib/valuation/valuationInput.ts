import type { LocationSize, Overrides } from '@quiver/types'
import { profileForSize } from '@quiver/types'
import type { ValuationInput } from './engine'

export function buildValuationInput(
  locationSize: LocationSize,
  locationCount: number,
  overrides: Overrides,
): ValuationInput {
  if (locationSize === 'multi') {
    return {
      size: 'large',
      locationCount,
      isMultiRollup: true,
      profile: profileForSize('large'),
      overrides,
    }
  }
  return {
    size: locationSize,
    locationCount: 1,
    isMultiRollup: false,
    profile: profileForSize(locationSize),
    overrides,
  }
}
