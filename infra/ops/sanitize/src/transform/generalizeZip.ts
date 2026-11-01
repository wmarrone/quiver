import { isUsCountry } from './usCountry.js'

export const ZIP3_POPULATION_FLOOR = 20000
export const ZIP3_BELOW_FLOOR = '000'

function fiveDigitZip(postalCode: string): string | null {
  const trimmed = postalCode.trim()
  if (trimmed === '') return null
  if (/^\d{5}-\d{4}$/.test(trimmed)) return trimmed.slice(0, 5)
  if (/^\d{9}$/.test(trimmed)) return trimmed.slice(0, 5)
  if (/^\d{5}$/.test(trimmed)) return trimmed
  return null
}

function zip3ForPopulation(zip3: string, population: number | undefined): string {
  if (population === undefined || population < ZIP3_POPULATION_FLOOR) return ZIP3_BELOW_FLOOR
  return zip3
}

/** US ZIPs become ZIP3, or `000` when the census population is under 20,000 or missing. */
export function generalizeZip(
  postalCode: string | null,
  country: string | null,
  populationByZip3: Readonly<Record<string, number>>,
): string | null {
  if (!isUsCountry(country)) return null
  if (postalCode == null) return null
  const zip5 = fiveDigitZip(postalCode)
  if (zip5 == null) return null
  const zip3 = zip5.slice(0, 3)
  return zip3ForPopulation(zip3, populationByZip3[zip3])
}
