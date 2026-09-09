import type { SunoFeedImportStatus } from '@quiver/types'
import type { SyntheticWindowStatus } from '../ingestGraph'

export function importStatusToSynthetic(
  importStatus: SunoFeedImportStatus | string | null | undefined,
): SyntheticWindowStatus {
  if (importStatus === 'consumed') return 'consumed'
  if (importStatus === 'gap') return 'gap'
  return 'pending'
}
