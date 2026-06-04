function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Read Noah session id from a slim action capture payload. */
export function noahSessionIdFromCapturePayload(rawPayload: unknown): string | null {
  if (!isRecord(rawPayload)) return null
  const session = rawPayload._session
  if (!isRecord(session)) return null
  const id = session.session_id
  if (id == null || id === '') return null
  return String(id)
}
