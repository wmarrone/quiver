/**
 * Visual-only pairing check (AC-15, AC-16). The same marker shows on the provider's screen so
 * the provider can see the right window is connected. It is never a join secret.
 */
export function PairingMarker({ marker }: { marker: string }) {
  return (
    <div
      data-testid="wall-pairing-marker"
      style={{
        marginTop: 24,
        padding: '12px 32px',
        border: '4px solid #ffffff',
        borderRadius: 16,
        fontSize: 48,
        letterSpacing: 8,
        fontWeight: 700,
      }}
    >
      {marker}
    </div>
  )
}
