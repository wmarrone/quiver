import { describe, expect, it } from 'vitest'

const integrationDbEnabled = process.env.QUIVER_INTEGRATION_DB === '1'

describe.skip('scratch unlisted database gate', () => {
  it('is not part of the integration include', () => {
    expect(integrationDbEnabled).toBe(true)
  })
})
