import type { CdrLineItem } from '../../../entities/CdrLineItem'
import { sunoProductSubtypeLabelToCode, sunoProductTypeLabelToCode } from './sunoCodeSets'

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
  line: Pick<CdrLineItem, 'typeCode' | 'subtypeCode' | 'description'>,
  input: PaymentLineItemMatchInput,
): boolean {
  const productTypeCode = sunoProductTypeLabelToCode(input.productType)
  const productSubtypeCode = sunoProductSubtypeLabelToCode(input.productSubtype)
  const description = normalize(input.description)

  if (line.typeCode !== productTypeCode) return false
  if (line.subtypeCode !== productSubtypeCode) return false
  if (description != null && normalize(line.description) !== description) return false
  return true
}

/**
 * Resolves a unique line item for a payment row within an invoice.
 * Returns null when zero or multiple lines match.
 */
export function resolvePaymentLineItemId(
  lines: Pick<CdrLineItem, 'id' | 'typeCode' | 'subtypeCode' | 'description'>[],
  input: PaymentLineItemMatchInput,
): string | null {
  const matches = lines.filter((line) => lineMatches(line, input))
  if (matches.length !== 1) return null
  return matches[0]!.id
}
