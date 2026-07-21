import { describe, expect, it } from 'vitest'
import { formatContactName } from '../contactName.js'

describe('formatContactName', () => {
  it('joins non-empty parts with spaces', () => {
    expect(
      formatContactName({
        prefix: 'Dr.',
        firstName: 'Jane',
        lastName: 'Smith',
        suffix: 'Jr.',
      }),
    ).toBe('Dr. Jane Smith Jr.')
  })

  it('omits empty/null optional parts', () => {
    expect(formatContactName({ firstName: 'Jane', lastName: 'Smith' })).toBe('Jane Smith')
    expect(
      formatContactName({ prefix: null, firstName: 'Jane', lastName: 'Smith', suffix: '  ' }),
    ).toBe('Jane Smith')
  })
})
