import type { CSSProperties } from 'react'
import { WALL_BODY_PX, WALL_MIN_BODY_PX, wallCenterStyle } from '../../wall/wallStyles'

const WALL_HEADING = 'How we measure your hearing'
const SCORE_RING_CAPTION = 'Your Speech Access Score: after testing'
const PROMISES: readonly string[] = [
  'One clear score, explained in plain language',
  'Your real-world listening goals',
  'Tracked over time across 12 dimensions of hearing care',
]

// FLO225-1 (Megan pre-merge confirmation) / FLO225P-2 (Mark): dropping the minute estimate is a
// one-line swap to Flo's approved fallback:
// "Testing is simple and painless, and we'll talk through what we find together."
const EXPECTATION_COPY =
  "Testing is simple and painless. It takes about 20 to 30 minutes, and we'll go through your results together right after."

const REFERRAL_HOLD_CHECK =
  'Confirm there is no medical-referral hold from the intake review before starting.'

const BULLSEYE_RING_RADII: readonly number[] = [68, 50, 32, 14]

const containerStyle: CSSProperties = {
  height: '100%',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'space-between',
  gap: 20,
  boxSizing: 'border-box',
  fontSize: WALL_BODY_PX,
}

const headingStyle: CSSProperties = {
  fontSize: 42,
  fontWeight: 700,
  margin: 0,
  lineHeight: 1.15,
  color: '#ffffff',
}

const middleBandStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 40,
  flex: 1,
  minHeight: 0,
}

const visualPanelStyle: CSSProperties = {
  flex: '0 0 46%',
  background: '#061a33',
  border: '2px solid rgba(255, 255, 255, 0.28)',
  borderRadius: 16,
  padding: '28px 24px',
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'space-around',
  gap: 20,
  boxSizing: 'border-box',
}

const visualItemStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 14,
  flex: '1 1 0',
}

const ringCaptionStyle: CSSProperties = {
  fontSize: WALL_MIN_BODY_PX,
  lineHeight: 1.3,
  margin: 0,
  color: '#e2ecf7',
  textAlign: 'center',
}

const promiseColumnStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
}

const promiseListStyle: CSSProperties = {
  listStyle: 'none',
  margin: 0,
  padding: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 22,
}

const promiseItemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 18,
  fontSize: 26,
  lineHeight: 1.3,
  color: '#ffffff',
}

const stepBadgeStyle: CSSProperties = {
  flexShrink: 0,
  width: 40,
  height: 40,
  borderRadius: '50%',
  background: '#ffffff',
  color: '#0b2545',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: WALL_MIN_BODY_PX,
  fontWeight: 700,
}

const expectationBarStyle: CSSProperties = {
  background: '#061a33',
  border: '2px solid rgba(255, 255, 255, 0.28)',
  borderRadius: 16,
  padding: '18px 28px',
  boxSizing: 'border-box',
}

const expectationTextStyle: CSSProperties = {
  fontSize: WALL_MIN_BODY_PX,
  lineHeight: 1.35,
  margin: 0,
  color: '#ffffff',
}

const notReadyStyle: CSSProperties = {
  ...wallCenterStyle,
  height: '100%',
  boxSizing: 'border-box',
}

const notReadyTextStyle: CSSProperties = {
  fontSize: WALL_BODY_PX,
  lineHeight: 1.4,
  margin: 0,
  color: '#e2ecf7',
}

const referralHoldCalloutStyle: CSSProperties = {
  border: '1px solid #f59e0b',
  borderLeft: '4px solid #b45309',
  background: '#fffbeb',
  color: '#78350f',
  borderRadius: 6,
  padding: '10px 12px',
}

const calloutLabelStyle: CSSProperties = {
  display: 'block',
  fontSize: 12,
  fontWeight: 700,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  marginBottom: 4,
}

const calloutBodyStyle: CSSProperties = {
  margin: 0,
  fontWeight: 600,
}

function QuietScoreRing() {
  return (
    <div style={visualItemStyle}>
      <svg
        width={160}
        height={160}
        viewBox="0 0 160 160"
        aria-hidden="true"
        focusable="false"
        data-testid="p01-score-ring"
      >
        <circle
          cx={80}
          cy={80}
          r={66}
          fill="none"
          stroke="rgba(255, 255, 255, 0.45)"
          strokeWidth={10}
          strokeDasharray="10 10"
        />
      </svg>
      <p style={ringCaptionStyle}>{SCORE_RING_CAPTION}</p>
    </div>
  )
}

function NeutralBullseyeIllustration() {
  return (
    <div style={visualItemStyle}>
      <svg
        width={160}
        height={160}
        viewBox="0 0 160 160"
        aria-hidden="true"
        focusable="false"
        data-testid="p01-neutral-bullseye"
      >
        {BULLSEYE_RING_RADII.map((radius, index) => (
          <circle
            key={radius}
            cx={80}
            cy={80}
            r={radius}
            fill="none"
            stroke={
              index === BULLSEYE_RING_RADII.length - 1
                ? 'rgba(255, 255, 255, 0.55)'
                : 'rgba(255, 255, 255, 0.35)'
            }
            strokeWidth={3}
          />
        ))}
      </svg>
    </div>
  )
}

function PromiseList() {
  return (
    <div style={promiseColumnStyle}>
      <ol style={promiseListStyle}>
        {PROMISES.map((promise, index) => (
          <li key={promise} style={promiseItemStyle}>
            <span aria-hidden="true" style={stepBadgeStyle}>
              {index + 1}
            </span>
            <span>{promise}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

export function P01BeforeTestingRender() {
  return (
    <div style={containerStyle} data-testid="p01-before-testing">
      <h1 style={headingStyle}>{WALL_HEADING}</h1>
      <div style={middleBandStyle}>
        <div style={visualPanelStyle}>
          <QuietScoreRing />
          <NeutralBullseyeIllustration />
        </div>
        <PromiseList />
      </div>
      <div style={expectationBarStyle}>
        <p style={expectationTextStyle}>{EXPECTATION_COPY}</p>
      </div>
    </div>
  )
}

export function P01BeforeTestingNotReady() {
  return (
    <div style={notReadyStyle} data-testid="p01-before-testing-not-ready">
      <h1 style={headingStyle}>{WALL_HEADING}</h1>
      <p style={notReadyTextStyle}>This screen is not ready yet.</p>
    </div>
  )
}

/** Provider-only visual callout mounted in PresenterStatusPanel via ProviderTools (FLO225P-4). */
export function P01BeforeTestingProviderCallout() {
  return (
    <div role="note" data-testid="p01-referral-hold-callout" style={referralHoldCalloutStyle}>
      <strong style={calloutLabelStyle}>Check before starting</strong>
      <p style={calloutBodyStyle}>{REFERRAL_HOLD_CHECK}</p>
    </div>
  )
}
