'use client'

import {
  MetricCard,
  MetricCardDelta,
  MetricCardLabel,
  MetricCardValue,
} from '@quiver/core-ui/components/ui/metric-card'

export function SectionCards() {
  return (
    <div className="@xl/main:grid-cols-4 grid grid-cols-1 gap-4 px-4 sm:grid-cols-2 lg:px-6">
      <MetricCard variant="gold">
        <MetricCardLabel>Active Targets</MetricCardLabel>
        <MetricCardValue>24</MetricCardValue>
        <MetricCardDelta tone="up">↑ +3 this month</MetricCardDelta>
      </MetricCard>

      <MetricCard variant="nightfall">
        <MetricCardLabel>In Diligence</MetricCardLabel>
        <MetricCardValue>7</MetricCardValue>
        <MetricCardDelta tone="flat">— unchanged</MetricCardDelta>
      </MetricCard>

      <MetricCard variant="forest">
        <MetricCardLabel>Closed YTD</MetricCardLabel>
        <MetricCardValue>11</MetricCardValue>
        <MetricCardDelta tone="up">↑ on target</MetricCardDelta>
      </MetricCard>

      <MetricCard variant="danger">
        <MetricCardLabel>Needs Action</MetricCardLabel>
        <MetricCardValue>3</MetricCardValue>
        <MetricCardDelta tone="warn">⚠ stalled</MetricCardDelta>
      </MetricCard>
    </div>
  )
}
