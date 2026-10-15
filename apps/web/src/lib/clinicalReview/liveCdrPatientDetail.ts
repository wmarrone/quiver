import type { CdrPatientDetailResponse, CdrPatientLiveDetailResponse } from '@quiver/types'

/** A body with no kind is a live patient. A merge redirect is not. */
export function liveCdrPatientDetail(
  data: CdrPatientDetailResponse | undefined,
): CdrPatientLiveDetailResponse | undefined {
  if (data == null || data.kind === 'merged') return undefined
  return data
}
