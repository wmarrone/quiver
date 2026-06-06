export function computeRevenuePerHourActual(
  revenueActual: number,
  hoursAvailableActual: number,
): number | null {
  if (hoursAvailableActual <= 0) {
    return null
  }
  return Math.round(revenueActual / hoursAvailableActual)
}
