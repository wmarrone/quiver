import type { AssumptionCode } from './assumptions.js'
import { LINE_ITEMS } from './lineItems.js'
import type { LineItemCode } from './lineItems.js'
import type { RoleCode, RoleCompensation } from './roles.js'

/** Commission % is sourced from `roles`, not `rates`, to avoid duplication. */
const RATE_CODES_FROM_ROLES = new Set<LineItemCode>([
  'provider_commission',
  'tech_commission',
  'office_commission',
])

export type SizeProfile = {
  assumptions: Record<AssumptionCode, number>
  rates: Partial<Record<LineItemCode, number>>
  fixed: Partial<Record<LineItemCode, number>>
  roles: Record<RoleCode, RoleCompensation>
}

function ratesFromLineItems(size: 'small' | 'large'): Partial<Record<LineItemCode, number>> {
  const out: Partial<Record<LineItemCode, number>> = {}
  for (const li of LINE_ITEMS) {
    if (li.kind !== 'percentage' || li.defaultPerSize == null) continue
    if (RATE_CODES_FROM_ROLES.has(li.code)) continue
    out[li.code] = size === 'small' ? li.defaultPerSize.small : li.defaultPerSize.large
  }
  return out
}

function fixedFromLineItems(size: 'small' | 'large'): Partial<Record<LineItemCode, number>> {
  const out: Partial<Record<LineItemCode, number>> = {}
  for (const li of LINE_ITEMS) {
    if (li.kind !== 'fixed_amount' || li.defaultPerSize == null) continue
    out[li.code] = size === 'small' ? li.defaultPerSize.small : li.defaultPerSize.large
  }
  return out
}

const ASSUMPTIONS_SMALL: Record<AssumptionCode, number> = {
  patients_per_month: 8,
  binaural_rate_pct: 90,
  ha_asp: 2700,
  ha_cogs_per_unit: 700,
  tpa_patients_per_month: 3,
  tpa_binaural_rate_pct: 100,
  tpa_dispense_fee: 425,
  revenue_improvement_pct: 10,
  cogs_improvement_pct: 18.2,
}

const ASSUMPTIONS_LARGE: Record<AssumptionCode, number> = {
  patients_per_month: 12,
  binaural_rate_pct: 90,
  ha_asp: 2175,
  ha_cogs_per_unit: 670,
  tpa_patients_per_month: 0,
  tpa_binaural_rate_pct: 100,
  tpa_dispense_fee: 425,
  revenue_improvement_pct: 9,
  cogs_improvement_pct: 25.2,
}

const ROLES_SMALL: Record<RoleCode, RoleCompensation> = {
  provider: { annualSalary: 55_000, commissionPct: 6 },
  tech: { annualSalary: 0, commissionPct: 0 },
  office_manager: { annualSalary: 37_000, commissionPct: 1 },
}

const ROLES_LARGE: Record<RoleCode, RoleCompensation> = {
  provider: { annualSalary: 70_000, commissionPct: 6 },
  tech: { annualSalary: 0, commissionPct: 2 },
  office_manager: { annualSalary: 37_000, commissionPct: 1 },
}

export const PROFILE_SMALL: SizeProfile = {
  assumptions: ASSUMPTIONS_SMALL,
  rates: ratesFromLineItems('small'),
  fixed: fixedFromLineItems('small'),
  roles: ROLES_SMALL,
}

export const PROFILE_LARGE: SizeProfile = {
  assumptions: ASSUMPTIONS_LARGE,
  rates: ratesFromLineItems('large'),
  fixed: fixedFromLineItems('large'),
  roles: ROLES_LARGE,
}

export function profileForSize(size: 'small' | 'large'): SizeProfile {
  return size === 'small' ? PROFILE_SMALL : PROFILE_LARGE
}
