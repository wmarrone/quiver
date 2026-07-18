export interface PayerChannelDefinition {
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Appointment-type billing channel for VCP opportunity splits.
 * Orthogonal to `quiver_appointment_type_key` (what kind of visit).
 * Distinct from `PAYER_TYPES` (CMS-1500 insurance program on patient policies).
 */
export const PAYER_CHANNELS: readonly PayerChannelDefinition[] = [
  {
    key: 'tpa',
    name: 'TPA',
    description: 'Managed-care / third-party administrator channel.',
  },
  {
    key: 'private',
    name: 'Private pay',
    description: 'Private-pay channel.',
  },
] as const

export type PayerChannelKey = (typeof PAYER_CHANNELS)[number]['key']

export const PAYER_CHANNEL_BY_KEY: ReadonlyMap<string, PayerChannelDefinition> = new Map(
  PAYER_CHANNELS.map((c) => [c.key, c]),
)

export function isPayerChannelKey(value: string): value is PayerChannelKey {
  return PAYER_CHANNEL_BY_KEY.has(value)
}
