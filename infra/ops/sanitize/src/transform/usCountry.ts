const US_COUNTRY_NAMES = new Set(['us', 'usa', 'united states'])

/**
 * D10: a null country counts as US. Any other value must trim, case-insensitively,
 * to US, USA, or UNITED STATES. CdrPatient.country is varchar(128) nullable.
 */
export function isUsCountry(country: string | null | undefined): boolean {
  if (country == null) return true
  return US_COUNTRY_NAMES.has(country.trim().toLowerCase())
}
