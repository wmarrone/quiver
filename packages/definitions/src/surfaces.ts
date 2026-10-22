import type { DefinitionSurface } from '@quiver/types'
import type { DefinitionId } from './catalog.js'

/** VCP attribution page. Membership is explicit so a new id does not land here by prefix. */
export const VCP_PAGE_IDS = [
  'rule.excluded-invoice-statuses',
  'rule.countable-invoice',
  'rule.active-line',
  'rule.hearing-aid-line',
  'rule.new-patient-sale-window',
  'rule.testing-appointment',
  'rule.first-test-tie-break',
  'rule.tested-not-sold',
  'rule.new-patient-membership',
  'rule.repurchase-opportunity',
  'rule.kept-visit-statuses',
  'rule.unattributed-location',
  'rule.nonclinical-unit-grants',
  'datapoint.qualifying-hearing-test',
  'datapoint.new-patient',
  'datapoint.repurchase-opportunity',
  'datapoint.testing-appointment-scheduled',
  'datapoint.testing-appointment-kept',
  'datapoint.haid-sale',
  'datapoint.revenue',
  'datapoint.booked-channel',
  'datapoint.billed-channel',
  'datapoint.active-database-patient',
  'datapoint.provider-hours-available',
  'datapoint.provider-hours-used',
  'vcp.revenue-cents',
  'vcp.revenue-dollars',
  'vcp.ha-units',
  'vcp.tpa-units',
  'vcp.tpa-unit-percent',
  'vcp.atp',
  'vcp.private-atp',
  'vcp.tpa-fit-fee',
  'vcp.tpa-add-on',
  'vcp.active-database',
  'vcp.decline-rate',
  'vcp.hours-available',
  'vcp.used-provider-hours',
  'vcp.utilization',
  'vcp.revenue-per-hour',
  'vcp.patient-opp-scheduled',
  'vcp.patient-opportunity',
  'vcp.show-rate',
  'vcp.patient-opp-kept',
  'vcp.test-appt-scheduled',
  'vcp.test-appt-kept',
  'vcp.test-appt-no-show',
  'vcp.test-appt-canceled',
  'vcp.opportunistic-opps',
  'vcp.opportunistic-closed',
  'vcp.opportunistic-share',
  'vcp.close-rate',
  'vcp.new-patients',
  'vcp.new-patient-tpa',
  'vcp.new-patient-private',
  'vcp.new-patient-channel-series',
  'vcp.booked-tpa-sold-private',
  'vcp.booked-private-sold-tpa',
  'vcp.tpa-fit-rate',
  'vcp.repurchase-opportunity',
  'vcp.repurchase-rate',
  'vcp.repurchase-rate-monthly',
  'vcp.tested-not-sold-count',
  'vcp.avail-new',
  'vcp.tpa-new',
  'vcp.minutes-existing',
  'vcp.existing-patients-seen',
  'vcp.existing-seen-rate',
  'vcp.minutes-new-helped',
  'vcp.minutes-new-not-helped',
  'vcp.minutes-tpa-helped',
] as const satisfies readonly DefinitionId[]

/**
 * Financial architecture page. Payment and adjustment stay off the VCP page.
 * The shared invoice rules are listed here as well as on the VCP page.
 */
export const FINANCIAL_PAGE_IDS = [
  'rule.excluded-invoice-statuses',
  'rule.countable-invoice',
  'rule.active-line',
  'rule.upcoming-opportunity-visit',
  'rule.billing-queue-statuses',
  'rule.stuck-visit-statuses',
  'rule.device-product-types',
  'rule.serial-product-types',
  'rule.unattributed-location',
  'rule.nonclinical-unit-grants',
  'datapoint.revenue',
  'datapoint.payment',
  'datapoint.adjustment',
  'datapoint.billed-channel',
  'financial.invoiced',
  'financial.delivered',
  'financial.delivered-unverified',
  'financial.collected',
  'financial.adjustments',
  'financial.draft-payments',
  'financial.refunds',
  'financial.net-delivered',
  'financial.upcoming-opportunity-visits',
  'financial.upcoming-invoiced',
  'financial.billing-queue',
] as const satisfies readonly DefinitionId[]

const VCP_SET = new Set<string>(VCP_PAGE_IDS)
const FINANCIAL_SET = new Set<string>(FINANCIAL_PAGE_IDS)

export function definitionSurfaces(id: string): DefinitionSurface[] {
  const surfaces: DefinitionSurface[] = []
  if (VCP_SET.has(id)) surfaces.push('vcp')
  if (FINANCIAL_SET.has(id)) surfaces.push('financial')
  return surfaces
}
