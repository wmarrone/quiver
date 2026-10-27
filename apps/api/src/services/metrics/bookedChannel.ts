/**
 * Booked channel is the appointment type's payer channel. Unmapped types
 * count as private. Billed channel is {@link ./billedChannel}.
 */
export function bookedChannelCaseSql(appointmentTypeAlias = 'apt'): string {
  return `CASE WHEN ${appointmentTypeAlias}.payer_channel = 'tpa' THEN 'tpa' ELSE 'private' END`
}
