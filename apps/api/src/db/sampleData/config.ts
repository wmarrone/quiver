/**
 * Editable source of truth for the VCP sample-data generator.
 * Flip `dryRun` to false to persist; set `reset` to purge `[SAMPLE]` orgs first.
 *
 * @see apps/api/src/db/sampleData/run.ts
 */

export interface Range {
  /** Inclusive lower bound (dollars, counts, hours, or 0..1 rates depending on field). */
  min: number
  /** Inclusive upper bound. */
  max: number
}

export interface PayerMix {
  /** 0..1 of hearing-aid sales that are managed-care / TPA. */
  tpaShare: number
}

export interface SaleEconomics {
  /**
   * Full private-pay HAID invoice total (this IS private ATP).
   * VCP ATP is per-invoice and Archimedes prefers private ATP.
   */
  privateTransactionPrice: Range
  /**
   * Fraction of sales that are binaural (2 units); rest monaural.
   * Avg units/sale = 1 + binauralShare. Affects unit counts only, not ATP.
   */
  binauralShare: number
}

export interface TpaEconomics {
  /** FEE line → cdr_fee_mapping role `tpa_fitting_fee`. */
  fitFee: Range
  /** FEE line → role `tpa_addl`. */
  additional: Range
  /** Values written to `managed_care_plan`. */
  planNames: string[]
}

/**
 * Provider/location counts, hours, demand, and utilization are coupled in VCP.
 * Model them as one coherent capacity chain.
 */
export interface CapacityModel {
  locations: Range
  /** Clinician density; total providers = max(1, round(locations × density)). */
  providersPerLocation: Range
  /**
   * Probability a provider covers each additional office beyond their home
   * (chained; capped at 3 locations total including home).
   */
  multiLocationShare: number
  primaryWeeklyHours: Range
  satelliteWeeklyHours: Range
  /** 0..1; generator sizes visit volume so used/available lands here. */
  targetUtilization: Range
}

export interface PracticeArchetype {
  key: string
  weight: number
  capacity: CapacityModel
  hearingTestsPerProviderMonth: Range
  patientsPerProviderPanel: Range
  /** >= 54 so repurchase (>4y) is exercised. */
  monthsHistory: number
  closeRate: Range
  repurchaseShare: number
  payerMix: PayerMix
  pricing: SaleEconomics
  tpa: TpaEconomics
}

export interface PortfolioConfig {
  name: string
  type: 'network' | 'investor'
  practices: number
  archetypeKeys?: string[]
}

export interface OperationalLayerConfig {
  contacts: boolean
  vendorsAndContracts: boolean
  opsLicenses: boolean
  equipment: boolean
  /** Fan out scope=network rows to member practices. */
  networkScopedRows: boolean
  vendorsPerPractice: Range
  equipmentPerLocation: Range
  licensesPerPractice: Range
}

export interface SampleDataConfig {
  seed: number
  orgPrefix: string
  authDomainSuffix: string
  /** When true, print plan only — no DB writes. */
  dryRun: boolean
  /** When true (and not dryRun), purge existing orgPrefix-tagged orgs first. */
  reset: boolean
  usersPerPractice: number
  portfolios: PortfolioConfig[]
  standalonePractices: number
  archetypes: PracticeArchetype[]
  operational: OperationalLayerConfig
  /** Soft cap on practices generated this run (safety). */
  maxPractices: number
}

export const SAMPLE_DATA_CONFIG: SampleDataConfig = {
  seed: 42,
  orgPrefix: '[SAMPLE]',
  authDomainSuffix: 'example.com',
  // Flip to false to actually write.
  dryRun: false,
  reset: true,
  usersPerPractice: 2,
  maxPractices: 40,
  portfolios: [
    { name: 'Midwest Hearing Network', type: 'network', practices: 4 },
    { name: 'Arrow Peak Capital', type: 'investor', practices: 3 },
  ],
  standalonePractices: 2,
  operational: {
    contacts: true,
    vendorsAndContracts: true,
    opsLicenses: true,
    equipment: true,
    networkScopedRows: true,
    vendorsPerPractice: { min: 2, max: 4 },
    equipmentPerLocation: { min: 3, max: 6 },
    licensesPerPractice: { min: 2, max: 4 },
  },
  archetypes: [
    {
      key: 'premium-private',
      weight: 3,
      monthsHistory: 54,
      repurchaseShare: 0.3,
      capacity: {
        locations: { min: 1, max: 2 },
        providersPerLocation: { min: 1.0, max: 1.3 },
        multiLocationShare: 0.15,
        primaryWeeklyHours: { min: 34, max: 40 },
        satelliteWeeklyHours: { min: 8, max: 16 },
        targetUtilization: { min: 0.65, max: 0.82 },
      },
      hearingTestsPerProviderMonth: { min: 30, max: 45 },
      patientsPerProviderPanel: { min: 900, max: 1500 },
      closeRate: { min: 0.45, max: 0.6 },
      payerMix: { tpaShare: 0.1 },
      pricing: {
        privateTransactionPrice: { min: 6500, max: 8500 },
        binauralShare: 0.85,
      },
      tpa: {
        fitFee: { min: 250, max: 500 },
        additional: { min: 150, max: 400 },
        planNames: ['TruHearing', 'UnitedHealthcare Hearing'],
      },
    },
    {
      key: 'balanced',
      weight: 5,
      monthsHistory: 54,
      repurchaseShare: 0.28,
      capacity: {
        locations: { min: 2, max: 4 },
        providersPerLocation: { min: 0.9, max: 1.2 },
        multiLocationShare: 0.3,
        primaryWeeklyHours: { min: 32, max: 40 },
        satelliteWeeklyHours: { min: 10, max: 20 },
        targetUtilization: { min: 0.62, max: 0.8 },
      },
      hearingTestsPerProviderMonth: { min: 40, max: 60 },
      patientsPerProviderPanel: { min: 800, max: 1300 },
      closeRate: { min: 0.4, max: 0.52 },
      payerMix: { tpaShare: 0.35 },
      pricing: {
        privateTransactionPrice: { min: 4500, max: 6000 },
        binauralShare: 0.8,
      },
      tpa: {
        fitFee: { min: 250, max: 600 },
        additional: { min: 150, max: 450 },
        planNames: ['TruHearing', 'UnitedHealthcare Hearing', 'NationsBenefits'],
      },
    },
    {
      key: 'tpa-heavy',
      weight: 2,
      monthsHistory: 54,
      repurchaseShare: 0.25,
      capacity: {
        locations: { min: 3, max: 8 },
        providersPerLocation: { min: 1.0, max: 1.5 },
        multiLocationShare: 0.45,
        primaryWeeklyHours: { min: 30, max: 40 },
        satelliteWeeklyHours: { min: 8, max: 20 },
        targetUtilization: { min: 0.6, max: 0.78 },
      },
      hearingTestsPerProviderMonth: { min: 55, max: 80 },
      patientsPerProviderPanel: { min: 700, max: 1200 },
      closeRate: { min: 0.35, max: 0.45 },
      payerMix: { tpaShare: 0.6 },
      pricing: {
        privateTransactionPrice: { min: 3500, max: 5000 },
        binauralShare: 0.75,
      },
      tpa: {
        fitFee: { min: 300, max: 700 },
        additional: { min: 200, max: 500 },
        planNames: ['TruHearing', 'UnitedHealthcare Hearing', 'NationsBenefits', 'HearUSA'],
      },
    },
  ],
}
