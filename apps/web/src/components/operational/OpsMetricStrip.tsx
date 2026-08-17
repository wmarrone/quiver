import {
  groupAttentionItems,
  type OpsSignals,
  type Severity,
} from '@/components/operational/opsSignals'
import { formatUsdCompactFromCents } from '@/lib/format'
import {
  MetricCardDelta,
  MetricCardLabel,
  MetricCardValue,
  SignatureCard,
} from '@quiver/core-ui/components/ui/metric-card'

type OpsMetricStripProps = {
  signals: OpsSignals
  /** Extra leading KPI (e.g. practice or site count at portfolio level). */
  leading?: { label: string; value: string | number; hint?: string } | null
  loading?: boolean
}

function attentionVariant(worst: Severity | null): 'danger' | 'gold' | 'forest' {
  if (worst === 'critical' || worst === 'warning') return 'danger'
  if (worst === 'info') return 'gold'
  return 'forest'
}

export function OpsMetricStrip({ signals, leading = null, loading = false }: OpsMetricStripProps) {
  const attentionCount = groupAttentionItems(signals.attention).length
  const attentionHint =
    attentionCount === 0
      ? 'Nothing due soon'
      : signals.worst === 'critical'
        ? 'Includes overdue / critical'
        : 'Within 90 days'

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {leading != null ? (
        <SignatureCard variant="steel" contentClassName="pb-3.5">
          <MetricCardLabel>{leading.label}</MetricCardLabel>
          <MetricCardValue>{loading ? '…' : leading.value}</MetricCardValue>
          {leading.hint != null ? (
            <MetricCardDelta tone="flat">{leading.hint}</MetricCardDelta>
          ) : null}
        </SignatureCard>
      ) : (
        <SignatureCard variant="steel" contentClassName="pb-3.5">
          <MetricCardLabel>Locations</MetricCardLabel>
          <MetricCardValue>{loading ? '…' : signals.counts.locations}</MetricCardValue>
          <MetricCardDelta tone="flat">
            {signals.counts.contracts} contracts · {signals.counts.licenses} licenses
          </MetricCardDelta>
        </SignatureCard>
      )}

      <SignatureCard variant="gold" contentClassName="pb-3.5">
        <MetricCardLabel>Annual run-rate</MetricCardLabel>
        <MetricCardValue>
          {loading ? '…' : formatUsdCompactFromCents(signals.annualSpendCents)}
        </MetricCardValue>
        <MetricCardDelta tone="flat">
          {signals.oneTimeSpendCents !== 0
            ? `${formatUsdCompactFromCents(signals.oneTimeSpendCents)} one-time`
            : `${signals.counts.contracts} active contracts`}
        </MetricCardDelta>
      </SignatureCard>

      <SignatureCard variant="forest" contentClassName="pb-3.5">
        <MetricCardLabel>Equipment value</MetricCardLabel>
        <MetricCardValue>
          {loading ? '…' : formatUsdCompactFromCents(signals.assetValueCents)}
        </MetricCardValue>
        <MetricCardDelta tone="flat">
          {signals.counts.equipment} assets
          {signals.equipmentReadiness.calibrationOverdue > 0
            ? ` · ${signals.equipmentReadiness.calibrationOverdue} cal overdue`
            : ''}
        </MetricCardDelta>
      </SignatureCard>

      <SignatureCard variant={attentionVariant(signals.worst)} contentClassName="pb-3.5">
        <MetricCardLabel>Needs attention</MetricCardLabel>
        <MetricCardValue>{loading ? '…' : attentionCount}</MetricCardValue>
        <MetricCardDelta
          tone={
            signals.worst === 'critical' || signals.worst === 'warning'
              ? 'warn'
              : attentionCount === 0
                ? 'up'
                : 'flat'
          }
        >
          {attentionHint}
        </MetricCardDelta>
      </SignatureCard>
    </div>
  )
}
