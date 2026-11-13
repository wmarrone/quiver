import { describe, expect, it } from 'vitest'
import {
  CONFIRMATION_REPREVIEW,
  DEACTIVATE_IWMS_RECORD_DESCRIPTION,
  DEACTIVATED_NOT_DELETED,
  DEPENDENTS_WEB_DELETE,
  DOCUMENT_FILE_KEPT,
  NO_AGENT_UNDO,
  PREVIEW_IWMS_DEACTIVATION_DESCRIPTION,
  RECORD_STAYS,
  TAG_ASSIGNMENTS_GONE,
  TAG_ASSIGNMENTS_NOT_RESTORED,
} from '../iwmsDeactivateCopy'

const SENTENCES = [
  RECORD_STAYS,
  DEACTIVATED_NOT_DELETED,
  TAG_ASSIGNMENTS_GONE,
  TAG_ASSIGNMENTS_NOT_RESTORED,
  NO_AGENT_UNDO,
  DOCUMENT_FILE_KEPT,
]

describe('deactivation copy', () => {
  it('descriptions contain the card warning sentences', () => {
    for (const sentence of SENTENCES) {
      expect(PREVIEW_IWMS_DEACTIVATION_DESCRIPTION).toContain(sentence)
      expect(DEACTIVATE_IWMS_RECORD_DESCRIPTION).toContain(sentence)
    }
    expect(DEACTIVATE_IWMS_RECORD_DESCRIPTION).toContain(CONFIRMATION_REPREVIEW)
    expect(DEACTIVATE_IWMS_RECORD_DESCRIPTION).toContain('5 minutes')
    expect(DEACTIVATE_IWMS_RECORD_DESCRIPTION).toContain('works once')
    expect(DEACTIVATE_IWMS_RECORD_DESCRIPTION).toContain('one record')
    expect(DEACTIVATE_IWMS_RECORD_DESCRIPTION).toContain(DEPENDENTS_WEB_DELETE)
    expect(PREVIEW_IWMS_DEACTIVATION_DESCRIPTION).toContain('go-ahead')
    expect(PREVIEW_IWMS_DEACTIVATION_DESCRIPTION).not.toContain('practiceSlug is required')
  })
})
