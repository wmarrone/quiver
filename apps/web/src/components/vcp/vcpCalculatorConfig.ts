export type VcpValueFormat = 'currency' | 'percent' | 'count'

export type VcpFooterVariant = 'indicators' | 'values'

export type VcpBenchmarkLabel = 'DA VINCI' | 'DV'

export type VcpMetricCardConfig = {
  label: string
  format: VcpValueFormat
  footerVariant: VcpFooterVariant
  benchmarkLabel: VcpBenchmarkLabel
}

export type VcpCalculatorRowConfig = {
  columns: number
  cards: readonly VcpMetricCardConfig[]
}

export function formatVcpValue(format: VcpValueFormat): string {
  switch (format) {
    case 'currency':
      return '$0'
    case 'percent':
      return '0%'
    case 'count':
      return '0'
  }
}

export const VCP_CALCULATOR_ROWS: readonly VcpCalculatorRowConfig[] = [
  {
    columns: 1,
    cards: [
      {
        label: 'ANNUAL REVENUE',
        format: 'currency',
        footerVariant: 'indicators',
        benchmarkLabel: 'DA VINCI',
      },
    ],
  },
  {
    columns: 4,
    cards: [
      {
        label: 'AV NEW ACT',
        format: 'count',
        footerVariant: 'indicators',
        benchmarkLabel: 'DA VINCI',
      },
      { label: 'CLOSE', format: 'count', footerVariant: 'indicators', benchmarkLabel: 'DA VINCI' },
      { label: 'ATP', format: 'currency', footerVariant: 'indicators', benchmarkLabel: 'DA VINCI' },
      { label: 'REP', format: 'count', footerVariant: 'indicators', benchmarkLabel: 'DA VINCI' },
    ],
  },
  {
    columns: 6,
    cards: [
      {
        label: 'AVAILABLE HOURS',
        format: 'count',
        footerVariant: 'indicators',
        benchmarkLabel: 'DV',
      },
      {
        label: 'TIME ON EXISTING',
        format: 'count',
        footerVariant: 'indicators',
        benchmarkLabel: 'DV',
      },
      {
        label: 'TIME NEW HELPED',
        format: 'count',
        footerVariant: 'indicators',
        benchmarkLabel: 'DV',
      },
      {
        label: 'TIME NEW NOT HELPED',
        format: 'count',
        footerVariant: 'indicators',
        benchmarkLabel: 'DV',
      },
      {
        label: 'ACTIVE DATABASE',
        format: 'count',
        footerVariant: 'indicators',
        benchmarkLabel: 'DV',
      },
      {
        label: 'ANNUAL DECLINE',
        format: 'percent',
        footerVariant: 'indicators',
        benchmarkLabel: 'DV',
      },
    ],
  },
  {
    columns: 8,
    cards: [
      { label: 'TAM', format: 'count', footerVariant: 'indicators', benchmarkLabel: 'DV' },
      { label: 'COMP SCORE', format: 'count', footerVariant: 'indicators', benchmarkLabel: 'DV' },
      { label: 'LEADS', format: 'count', footerVariant: 'indicators', benchmarkLabel: 'DV' },
      { label: 'SCHEDULED', format: 'count', footerVariant: 'indicators', benchmarkLabel: 'DV' },
      { label: 'OPPS', format: 'count', footerVariant: 'indicators', benchmarkLabel: 'DV' },
      { label: 'TNS', format: 'count', footerVariant: 'indicators', benchmarkLabel: 'DV' },
      { label: 'LEAKAGE', format: 'count', footerVariant: 'indicators', benchmarkLabel: 'DV' },
      { label: '3+ ATL', format: 'count', footerVariant: 'indicators', benchmarkLabel: 'DV' },
    ],
  },
  {
    columns: 3,
    cards: [
      { label: 'UNITS', format: 'count', footerVariant: 'indicators', benchmarkLabel: 'DV' },
      { label: 'TPA', format: 'count', footerVariant: 'indicators', benchmarkLabel: 'DV' },
      { label: '% TPA', format: 'percent', footerVariant: 'indicators', benchmarkLabel: 'DV' },
    ],
  },
  {
    columns: 1,
    cards: [
      {
        label: 'REVENUE / HOUR',
        format: 'currency',
        footerVariant: 'values',
        benchmarkLabel: 'DA VINCI',
      },
    ],
  },
]
