/**
 * Stops that still fail the run. A new kind belongs in this list.
 * schema_mismatch and safe_column_unknown are the image-document stops.
 */
export const CLASS_B_STOPS = [
  'structure',
  'unmapped_table',
  'unmapped_column',
  'map_determination_mismatch',
  'watermark',
  'identity_probe',
  'provenance',
  'json_id_path',
  'host_type',
  'min_id',
  'orphan_ceiling',
  'schema_mismatch',
  'safe_column_unknown',
] as const

export type ClassBStop = (typeof CLASS_B_STOPS)[number]

/** A production stop names its kind. A kind that is not in the planted list cannot be thrown. */
export function requireClassB(kind: ClassBStop): void {
  if (!CLASS_B_STOPS.includes(kind)) throw new Error(`no planted case for ${kind}`)
}
