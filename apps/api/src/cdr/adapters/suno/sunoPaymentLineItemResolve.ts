import type { CdrLineItem } from '../../../entities/CdrLineItem'

export type PaymentLineItemMatchInput = {
  productType: string | null
  productSubtype: string | null
  description: string | null
}

function normalize(value: string | null | undefined): string | null {
  if (value == null) return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function lineMatches(
  line: Pick<CdrLineItem, 'type' | 'subtype' | 'description'>,
  input: PaymentLineItemMatchInput,
): boolean {
  const productType = normalize(input.productType)
  const productSubtype = normalize(input.productSubtype)
  const description = normalize(input.description)

  if (normalize(line.type) !== productType) return false
  if (normalize(line.subtype) !== productSubtype) return false
  if (description != null && normalize(line.description) !== description) return false
  return true
}

/**
 * Resolves a unique line item for a payment row within an invoice.
 * Returns null when zero or multiple lines match.
 */
export function resolvePaymentLineItemId(
  lines: Pick<CdrLineItem, 'id' | 'type' | 'subtype' | 'description'>[],
  input: PaymentLineItemMatchInput,
): string | null {
  const matches = lines.filter((line) => lineMatches(line, input))
  if (matches.length !== 1) return null
  return matches[0]!.id
}
