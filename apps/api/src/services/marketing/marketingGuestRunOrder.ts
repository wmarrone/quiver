/** Newest evaluationAt first, then higher run id. Equal timestamps stay stable. */
export function orderGuestRunsByNewest<T extends { evaluationAt: Date; id: number }>(
  runs: readonly T[],
): T[] {
  return [...runs].sort((left, right) => {
    const byTime = right.evaluationAt.getTime() - left.evaluationAt.getTime()
    if (byTime !== 0) return byTime
    return right.id - left.id
  })
}
