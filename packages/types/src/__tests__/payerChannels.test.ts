import { describe, expect, it } from 'vitest'
import { PAYER_CHANNELS, isPayerChannelKey } from '../payerChannels.js'

describe('PAYER_CHANNELS', () => {
  it('defines tpa and private channels', () => {
    expect(PAYER_CHANNELS).toHaveLength(2)
    expect(PAYER_CHANNELS.map((c) => c.key)).toEqual(['tpa', 'private'])
  })

  it('identifies valid payer channel keys', () => {
    expect(isPayerChannelKey('tpa')).toBe(true)
    expect(isPayerChannelKey('private')).toBe(true)
    expect(isPayerChannelKey('medicare')).toBe(false)
    expect(isPayerChannelKey('invalid')).toBe(false)
  })
})
