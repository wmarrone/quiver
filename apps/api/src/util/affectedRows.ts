/** mysql2 may return an OkPacket or a one-element array of one. */
export function affectedRows(result: unknown): number {
  const header =
    typeof result === 'object' && result != null && !Array.isArray(result)
      ? (result as { affectedRows?: number })
      : Array.isArray(result) && typeof result[0] === 'object' && result[0] != null
        ? (result[0] as { affectedRows?: number })
        : null
  return Number(header?.affectedRows ?? 0)
}
