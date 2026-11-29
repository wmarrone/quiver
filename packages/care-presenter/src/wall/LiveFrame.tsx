import type { ReactNode } from 'react'
import type { CarePresenterPatientLabel } from '@quiver/types'
import { wallScreenStyle, WALL_MIN_BODY_PX } from './wallStyles'

/** `YYYY-MM-DD` to a plain month/day/year, without a timezone shift (AC-79). */
function formatDob(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (match == null) return iso
  return `${Number(match[2])}/${Number(match[3])}/${match[1]}`
}

/**
 * The seam (AC-79, C5, Bob-R2-4). The presenter, not the screen, draws the right-patient label,
 * outside the screen's own content. A screen cannot suppress or replace it.
 */
export function LiveFrame({
  label,
  children,
}: {
  label: CarePresenterPatientLabel
  children: ReactNode
}) {
  const name = `${label.givenName} ${label.familyName}`.trim()
  const dob = label.dateOfBirth == null ? '' : `DOB ${formatDob(label.dateOfBirth)}`
  return (
    <>
      <div
        data-testid="wall-patient-label"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          padding: '8px 24px',
          fontSize: WALL_MIN_BODY_PX,
          background: '#061a33',
          borderBottom: '2px solid #ffffff55',
        }}
      >
        <span>{name}</span>
        <span>{dob}</span>
      </div>
      <div style={wallScreenStyle} data-testid="wall-screen">
        {children}
      </div>
    </>
  )
}
