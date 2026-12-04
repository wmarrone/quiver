export const EXPECTED_QVR164_FAILURE_LABELS = {
  patient_retired: 'Patient chart inactive',
  href_rejected: 'Notice link rejected',
  session_missing: 'Session not found',
  merge_parties_missing: 'Merge parties missing',
  attempt_cap: 'Retry limit reached',
} as const

export const QVR164_ADDED_FAILURE_CODES = [
  'patient_retired',
  'href_rejected',
  'session_missing',
  'merge_parties_missing',
  'attempt_cap',
] as const
