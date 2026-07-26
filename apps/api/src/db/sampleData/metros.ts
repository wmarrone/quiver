/**
 * Curated real US metros for geographically coherent sample addresses.
 * lat/lng are kept for a future map layer; only address + timeZone are written today.
 */

export type Metro = {
  city: string
  state: string
  postalCodes: readonly string[]
  timeZone: string
  lat: number
  lng: number
  region: 'midwest' | 'south' | 'northeast' | 'west'
}

export const US_METROS: readonly Metro[] = [
  {
    city: 'Columbus',
    state: 'OH',
    postalCodes: ['43215', '43201', '43202', '43212'],
    timeZone: 'America/New_York',
    lat: 39.9612,
    lng: -82.9988,
    region: 'midwest',
  },
  {
    city: 'Cleveland',
    state: 'OH',
    postalCodes: ['44114', '44115', '44113'],
    timeZone: 'America/New_York',
    lat: 41.4993,
    lng: -81.6944,
    region: 'midwest',
  },
  {
    city: 'Indianapolis',
    state: 'IN',
    postalCodes: ['46204', '46202', '46220'],
    timeZone: 'America/Indiana/Indianapolis',
    lat: 39.7684,
    lng: -86.1581,
    region: 'midwest',
  },
  {
    city: 'Chicago',
    state: 'IL',
    postalCodes: ['60601', '60611', '60614', '60657'],
    timeZone: 'America/Chicago',
    lat: 41.8781,
    lng: -87.6298,
    region: 'midwest',
  },
  {
    city: 'Minneapolis',
    state: 'MN',
    postalCodes: ['55401', '55403', '55408'],
    timeZone: 'America/Chicago',
    lat: 44.9778,
    lng: -93.265,
    region: 'midwest',
  },
  {
    city: 'Milwaukee',
    state: 'WI',
    postalCodes: ['53202', '53203', '53211'],
    timeZone: 'America/Chicago',
    lat: 43.0389,
    lng: -87.9065,
    region: 'midwest',
  },
  {
    city: 'Detroit',
    state: 'MI',
    postalCodes: ['48226', '48201', '48202'],
    timeZone: 'America/Detroit',
    lat: 42.3314,
    lng: -83.0458,
    region: 'midwest',
  },
  {
    city: 'Kansas City',
    state: 'MO',
    postalCodes: ['64105', '64108', '64111'],
    timeZone: 'America/Chicago',
    lat: 39.0997,
    lng: -94.5786,
    region: 'midwest',
  },
  {
    city: 'St. Louis',
    state: 'MO',
    postalCodes: ['63101', '63103', '63108'],
    timeZone: 'America/Chicago',
    lat: 38.627,
    lng: -90.1994,
    region: 'midwest',
  },
  {
    city: 'Nashville',
    state: 'TN',
    postalCodes: ['37201', '37203', '37212'],
    timeZone: 'America/Chicago',
    lat: 36.1627,
    lng: -86.7816,
    region: 'south',
  },
  {
    city: 'Atlanta',
    state: 'GA',
    postalCodes: ['30303', '30308', '30309'],
    timeZone: 'America/New_York',
    lat: 33.749,
    lng: -84.388,
    region: 'south',
  },
  {
    city: 'Charlotte',
    state: 'NC',
    postalCodes: ['28202', '28203', '28204'],
    timeZone: 'America/New_York',
    lat: 35.2271,
    lng: -80.8431,
    region: 'south',
  },
  {
    city: 'Austin',
    state: 'TX',
    postalCodes: ['78701', '78702', '78704'],
    timeZone: 'America/Chicago',
    lat: 30.2672,
    lng: -97.7431,
    region: 'south',
  },
  {
    city: 'Dallas',
    state: 'TX',
    postalCodes: ['75201', '75204', '75206'],
    timeZone: 'America/Chicago',
    lat: 32.7767,
    lng: -96.797,
    region: 'south',
  },
  {
    city: 'Tampa',
    state: 'FL',
    postalCodes: ['33602', '33606', '33607'],
    timeZone: 'America/New_York',
    lat: 27.9506,
    lng: -82.4572,
    region: 'south',
  },
  {
    city: 'Orlando',
    state: 'FL',
    postalCodes: ['32801', '32803', '32804'],
    timeZone: 'America/New_York',
    lat: 28.5383,
    lng: -81.3792,
    region: 'south',
  },
  {
    city: 'Boston',
    state: 'MA',
    postalCodes: ['02108', '02116', '02118'],
    timeZone: 'America/New_York',
    lat: 42.3601,
    lng: -71.0589,
    region: 'northeast',
  },
  {
    city: 'Philadelphia',
    state: 'PA',
    postalCodes: ['19102', '19103', '19107'],
    timeZone: 'America/New_York',
    lat: 39.9526,
    lng: -75.1652,
    region: 'northeast',
  },
  {
    city: 'Pittsburgh',
    state: 'PA',
    postalCodes: ['15219', '15222', '15213'],
    timeZone: 'America/New_York',
    lat: 40.4406,
    lng: -79.9959,
    region: 'northeast',
  },
  {
    city: 'Denver',
    state: 'CO',
    postalCodes: ['80202', '80203', '80205'],
    timeZone: 'America/Denver',
    lat: 39.7392,
    lng: -104.9903,
    region: 'west',
  },
  {
    city: 'Phoenix',
    state: 'AZ',
    postalCodes: ['85003', '85004', '85012'],
    timeZone: 'America/Phoenix',
    lat: 33.4484,
    lng: -112.074,
    region: 'west',
  },
  {
    city: 'Seattle',
    state: 'WA',
    postalCodes: ['98101', '98104', '98109'],
    timeZone: 'America/Los_Angeles',
    lat: 47.6062,
    lng: -122.3321,
    region: 'west',
  },
  {
    city: 'Portland',
    state: 'OR',
    postalCodes: ['97201', '97204', '97209'],
    timeZone: 'America/Los_Angeles',
    lat: 45.5152,
    lng: -122.6784,
    region: 'west',
  },
  {
    city: 'San Diego',
    state: 'CA',
    postalCodes: ['92101', '92103', '92104'],
    timeZone: 'America/Los_Angeles',
    lat: 32.7157,
    lng: -117.1611,
    region: 'west',
  },
] as const

export type AddressFields = {
  addressLine1: string
  city: string
  state: string
  postalCode: string
  country: string
  timeZone: string
}

export function metrosInRegion(region: Metro['region']): Metro[] {
  return US_METROS.filter((m) => m.region === region)
}
