/**
 * Ranks rows of the hearing-test union so `rn = 1` is a patient's first
 * qualifying test: the earliest `test_at`, then the lower visit id on a tie.
 * The cohort, close rate, and the channel split all pick that same visit.
 */
export function firstQualifyingTestRankSql(extraPartition?: string): string {
  const partition =
    extraPartition != null ? `org_id, patient_id, ${extraPartition}` : 'org_id, patient_id'
  return `ROW_NUMBER() OVER (PARTITION BY ${partition} ORDER BY test_at ASC, visit_id ASC)`
}
