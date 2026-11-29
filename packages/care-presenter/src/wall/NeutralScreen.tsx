import type { ReactNode } from 'react'
import { wallCenterStyle } from './wallStyles'

/**
 * The neutral screen (section 9.6, AC-31, AC-32): Arrow branding and a generic welcome only. It is
 * the same for every patient and carries no patient, staff, or schedule information.
 */
export function NeutralScreen({ children }: { children?: ReactNode }) {
  return (
    <div style={wallCenterStyle} data-testid="wall-neutral">
      <div style={{ fontSize: 56, fontWeight: 700, letterSpacing: 1 }}>Arrow Audiology</div>
      <div>Welcome. Your care team will be with you shortly.</div>
      {children}
    </div>
  )
}
