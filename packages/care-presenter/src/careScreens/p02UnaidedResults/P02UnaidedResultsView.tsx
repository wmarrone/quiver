import type { CSSProperties } from 'react'
import {
  P02_WALL_FOOTER,
  type UnaidedResultsEarImpact,
  type UnaidedResultsScore,
} from '@quiver/types'
import type { PresentableScreenProps } from '../../contract'
import { WALL_BODY_PX, WALL_MIN_BODY_PX, wallCenterStyle } from '../../wall/wallStyles'
import { parseP02WallViewModel } from './p02ViewModel'

const WALL_HEADING = 'Your Results'
const NOT_READY_BODY = 'Your hearing test results are being prepared'
const UNLABELED_EAR_SUFFIX = 'your provider will go over this with you'

const containerStyle: CSSProperties = {
  height: '100%',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'space-between',
  gap: 24,
  boxSizing: 'border-box',
  fontSize: WALL_BODY_PX,
}

const headerRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 24,
  flexWrap: 'wrap',
}

const headingStyle: CSSProperties = {
  fontSize: 44,
  fontWeight: 700,
  margin: 0,
  lineHeight: 1.15,
  color: '#ffffff',
}

const bannerStyle: CSSProperties = {
  background: '#fef3c7',
  color: '#1e293b',
  border: '3px solid #f59e0b',
  borderRadius: 12,
  padding: '10px 22px',
  fontSize: WALL_MIN_BODY_PX,
  fontWeight: 700,
  lineHeight: 1.3,
}

const mainGridStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'stretch',
  gap: 36,
  flex: 1,
  minHeight: 0,
}

const cardStyle: CSSProperties = {
  flex: '1 1 0',
  background: '#061a33',
  border: '2px solid rgba(255, 255, 255, 0.3)',
  borderRadius: 16,
  padding: '28px 32px',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'center',
  gap: 20,
  boxSizing: 'border-box',
}

const scoreLabelStyle: CSSProperties = {
  fontSize: WALL_BODY_PX,
  fontWeight: 600,
  margin: 0,
  color: '#e2ecf7',
}

const scoreValueStyle: CSSProperties = {
  fontSize: 64,
  fontWeight: 700,
  margin: 0,
  lineHeight: 1.05,
  color: '#ffffff',
}

const scoreScaleStyle: CSSProperties = {
  fontSize: 32,
  fontWeight: 500,
  color: '#cbd5e1',
}

const barTrackStyle: CSSProperties = {
  width: '100%',
  height: 28,
  background: 'rgba(255, 255, 255, 0.16)',
  border: '2px solid rgba(255, 255, 255, 0.45)',
  borderRadius: 999,
  overflow: 'hidden',
  boxSizing: 'border-box',
}

const barFillBaseStyle: CSSProperties = {
  height: '100%',
  background: '#38bdf8',
  borderRadius: 999,
}

const sectionTitleStyle: CSSProperties = {
  fontSize: WALL_BODY_PX,
  fontWeight: 600,
  margin: 0,
  color: '#e2ecf7',
}

const earListStyle: CSSProperties = {
  listStyle: 'none',
  margin: 0,
  padding: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 20,
}

const earItemStyle: CSSProperties = {
  fontSize: WALL_BODY_PX,
  lineHeight: 1.35,
  color: '#ffffff',
  background: 'rgba(255, 255, 255, 0.08)',
  border: '2px solid rgba(255, 255, 255, 0.25)',
  borderRadius: 12,
  padding: '16px 20px',
}

const footerStyle: CSSProperties = {
  borderTop: '2px solid rgba(255, 255, 255, 0.28)',
  paddingTop: 18,
  margin: 0,
  fontSize: WALL_MIN_BODY_PX,
  lineHeight: 1.35,
  color: '#e2ecf7',
}

const notReadyStyle: CSSProperties = {
  ...wallCenterStyle,
  height: '100%',
  boxSizing: 'border-box',
}

const notReadyBodyStyle: CSSProperties = {
  fontSize: WALL_BODY_PX,
  lineHeight: 1.4,
  margin: 0,
  color: '#e2ecf7',
}

const notReadyFooterStyle: CSSProperties = {
  fontSize: WALL_MIN_BODY_PX,
  lineHeight: 1.35,
  margin: 0,
  color: '#cbd5e1',
}

function formatEarImpactLine(item: UnaidedResultsEarImpact): string {
  const earLabel = item.ear === 'left' ? 'Left ear' : 'Right ear'
  if (item.severityLabel == null) {
    return `${earLabel}: ${UNLABELED_EAR_SUFFIX}`
  }
  return `${earLabel}: ${item.severityLabel}`
}

function ScoreCard({ score }: { score: UnaidedResultsScore }) {
  const pct = Math.max(0, Math.min(100, (score.value / score.scaleMax) * 100))
  return (
    <div style={cardStyle} data-testid="p02-score-card">
      <p style={scoreLabelStyle}>{score.wallLabel}</p>
      <p style={scoreValueStyle} data-testid="p02-score-value">
        {score.value} <span style={scoreScaleStyle}>/ {score.scaleMax}</span>
      </p>
      <div style={barTrackStyle} aria-hidden="true">
        <div style={{ ...barFillBaseStyle, width: `${pct}%` }} />
      </div>
    </div>
  )
}

function PerEarImpactCard({ perEarImpact }: { perEarImpact: readonly UnaidedResultsEarImpact[] }) {
  return (
    <div style={cardStyle} data-testid="p02-per-ear-impact">
      <p style={sectionTitleStyle}>Each ear</p>
      <ul style={earListStyle}>
        {perEarImpact.map((item) => (
          <li key={item.ear} style={earItemStyle}>
            {formatEarImpactLine(item)}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function P02UnaidedResultsNotReady() {
  return (
    <div style={notReadyStyle} data-testid="p02-unaided-results-not-ready">
      <h1 style={headingStyle}>{WALL_HEADING}</h1>
      <p style={notReadyBodyStyle}>{NOT_READY_BODY}</p>
      <p style={notReadyFooterStyle}>{P02_WALL_FOOTER}</p>
    </div>
  )
}

export function P02UnaidedResultsRender({ viewModel }: PresentableScreenProps) {
  const vm = parseP02WallViewModel(viewModel)
  if (vm.readiness !== 'ready' || vm.score == null) {
    return <P02UnaidedResultsNotReady />
  }

  return (
    <div style={containerStyle} data-testid="p02-unaided-results">
      <div style={headerRowStyle}>
        <h1 style={headingStyle}>{WALL_HEADING}</h1>
        {vm.olderResultBanner != null && (
          <div style={bannerStyle} role="note" data-testid="p02-older-result-banner">
            {vm.olderResultBanner}
          </div>
        )}
      </div>

      <div style={mainGridStyle}>
        <ScoreCard score={vm.score} />
        <PerEarImpactCard perEarImpact={vm.perEarImpact} />
      </div>

      <p style={footerStyle} data-testid="p02-footer">
        {vm.footer}
      </p>
    </div>
  )
}
