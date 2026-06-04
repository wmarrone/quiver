import { describe, expect, it } from 'vitest'
import { defaultFormatEditValue, defaultParseEditValue } from '../formatted-editable-value-utils.js'

describe('FormattedEditableValue helpers', () => {
  it('formatEdit uses empty string for null', () => {
    expect(defaultFormatEditValue(null)).toBe('')
    expect(defaultFormatEditValue(42)).toBe('42')
  })

  it('parseEdit accepts empty and numeric strings', () => {
    expect(defaultParseEditValue('')).toBeNull()
    expect(defaultParseEditValue('  ')).toBeNull()
    expect(defaultParseEditValue('12.5')).toBe(12.5)
    expect(defaultParseEditValue('abc')).toBeNull()
  })
})
