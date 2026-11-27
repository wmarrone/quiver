/**
 * Round half to even.
 * An integer stays an integer string (`10`). Any other value has two places
 * (`1.005` → `1.00`, `1.015` → `1.02`).
 */
export function formatRounded(value: number): string {
  if (!Number.isFinite(value)) throw new Error('value is not finite')
  const negative = value < 0
  const abs = Math.abs(value)
  const text = abs.toString()
  if (/e/i.test(text)) return formatRounded(Number(abs.toFixed(12)) * (negative ? -1 : 1))
  const [whole = '0', frac = ''] = text.split('.')
  if (frac.length === 0 || /^0+$/.test(frac)) return `${negative ? '-' : ''}${whole}`
  const padded = `${frac}0000`
  const kept = padded.slice(0, 2)
  const next = padded[2] ?? '0'
  const rest = padded.slice(3)
  const lastKept = kept[1] ?? '0'
  const carry = next > '5' || (next === '5' && (/[1-9]/.test(rest) || Number(lastKept) % 2 !== 0))
  let combined = whole + kept
  if (carry) combined = String(Number(combined) + 1)
  combined = combined.padStart(whole.length + 2, '0')
  const head = combined.slice(0, -2)
  const tail = combined.slice(-2)
  return `${negative ? '-' : ''}${head}.${tail}`
}

export function roundHalfEven(value: number): number {
  return Number(formatRounded(value))
}
