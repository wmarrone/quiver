function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '')
}

export function sunoPatientUrl(
  appBaseUrl: string,
  patientEhrId: string | null | undefined,
): string | null {
  if (patientEhrId == null || patientEhrId.length === 0) return null
  return `${stripTrailingSlash(appBaseUrl)}/patients/${encodeURIComponent(patientEhrId)}/`
}

export function sunoAppointmentUrl(
  appBaseUrl: string,
  patientEhrId: string | null | undefined,
  visitEhrId: string | null | undefined,
): string | null {
  if (patientEhrId == null || patientEhrId.length === 0) return null
  if (visitEhrId == null || visitEhrId.length === 0) {
    return sunoPatientUrl(appBaseUrl, patientEhrId)
  }
  return `${stripTrailingSlash(appBaseUrl)}/patients/${encodeURIComponent(patientEhrId)}/appointments/${encodeURIComponent(visitEhrId)}`
}
