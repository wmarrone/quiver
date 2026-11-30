import { REVIEW_STATUSES } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import {
  EDGE_STROKE_VAR,
  FOCUS_BADGE_LABEL,
  FOCUS_BADGE_VARIANT,
  FOCUS_MEMBER_OUTLINE_CLASS,
  KIND_ACCENT_BORDER_CLASS,
  KIND_DOT_CLASS,
  LEGEND_SWATCH_CLASS,
  NODE_STATE_CLASS,
  PROVISIONAL_DOT_CLASS,
  REVIEW_BADGE_VARIANT,
  REVIEW_LABEL,
  SEARCH_MATCH_OUTLINE_CLASS,
} from '../definitionTokens'

const FORBIDDEN_STOCK_TAILWIND_COLORS =
  /\b(?:bg|text|border|border-l|ring|outline|fill|stroke)-(?:teal|blue|cyan|sky|indigo|purple|emerald|green|lime|yellow|orange|rose|fuchsia|slate|gray|zinc|neutral|stone)-\d{2,3}\b/

describe('definitionTokens', () => {
  it('uses only verified core-ui theme tokens with distinct Datapoint and Upstream tokens and no stock Tailwind colors', () => {
    const allTokenStrings = [
      ...Object.values(KIND_ACCENT_BORDER_CLASS),
      ...Object.values(KIND_DOT_CLASS),
      PROVISIONAL_DOT_CLASS,
      FOCUS_MEMBER_OUTLINE_CLASS,
      SEARCH_MATCH_OUTLINE_CLASS,
      ...Object.values(NODE_STATE_CLASS),
      ...Object.values(LEGEND_SWATCH_CLASS),
      ...Object.values(EDGE_STROKE_VAR),
    ]

    for (const tokenString of allTokenStrings) {
      expect(tokenString, `disallowed stock Tailwind color in "${tokenString}"`).not.toMatch(
        FORBIDDEN_STOCK_TAILWIND_COLORS,
      )
    }

    // Datapoint and Upstream must remain on distinct theme tokens
    expect(KIND_DOT_CLASS.datapoint).not.toBe(NODE_STATE_CLASS.upstream)
    expect(KIND_DOT_CLASS.datapoint).not.toContain('info')
    expect(KIND_ACCENT_BORDER_CLASS.datapoint).not.toContain('info')
    expect(NODE_STATE_CLASS.upstream).toContain('info')
    expect(EDGE_STROKE_VAR.upstream).toBe('var(--info)')

    // Single source of truth for review labels and variants
    for (const status of REVIEW_STATUSES) {
      expect(FOCUS_BADGE_LABEL[status]).toBe(REVIEW_LABEL[status])
      expect(FOCUS_BADGE_VARIANT[status]).toBe(REVIEW_BADGE_VARIANT[status])
    }
    expect(FOCUS_BADGE_LABEL['not-yet-defined']).toBe('Not yet defined')
  })
})
