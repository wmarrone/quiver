import type { CSSProperties } from 'react'

/**
 * Wall readability baseline (Q13, AC-66): body text at least 24 px for 8-10 ft on a 43-50 in
 * screen. Inline styles keep this guarantee independent of any app stylesheet.
 */
export const WALL_BODY_PX = 28
export const WALL_MIN_BODY_PX = 24

export const wallRootStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  display: 'flex',
  flexDirection: 'column',
  background: '#0b2545',
  color: '#ffffff',
  fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif',
  fontSize: WALL_BODY_PX,
  lineHeight: 1.45,
  cursor: 'none',
  userSelect: 'none',
}

export const wallCenterStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  textAlign: 'center',
  padding: 48,
  gap: 24,
}

export const wallScreenStyle: CSSProperties = {
  flex: 1,
  padding: '32px 64px',
  overflow: 'hidden',
}
