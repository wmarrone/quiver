/** Group real-ear curves by the projected session id. Does not read a raw capture. */
export function selectRemsInNoahSession<
  T extends { slug: string; ehrSessionId: string | null; data: unknown },
>(selected: T, siblings: readonly T[]): T[] {
  const selectedSessionId = selected.ehrSessionId
  const chosen: T[] = []
  for (const measure of siblings) {
    if (measure.slug === selected.slug || measure.data == null) continue
    if (selectedSessionId != null && measure.ehrSessionId !== selectedSessionId) continue
    chosen.push(measure)
  }
  return chosen
}
