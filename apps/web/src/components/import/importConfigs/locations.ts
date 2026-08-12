import type { ImportFieldConfig } from '@/components/import/types'

export const LOCATION_IMPORT_FIELDS: ImportFieldConfig[] = [
  {
    key: 'name',
    label: 'Name',
    aliases: ['name', 'location name', 'site', 'site name', 'clinic name'],
    required: true,
  },
  {
    key: 'type',
    label: 'Type',
    aliases: ['type', 'location type', 'site type'],
    required: true,
    help: 'physical or virtual',
  },
  {
    key: 'addressLine1',
    label: 'Address line 1',
    aliases: ['address', 'address1', 'address line 1', 'street', 'street address'],
  },
  {
    key: 'addressLine2',
    label: 'Address line 2',
    aliases: ['address2', 'address line 2', 'suite', 'unit'],
  },
  {
    key: 'city',
    label: 'City',
    aliases: ['city', 'town'],
  },
  {
    key: 'state',
    label: 'State',
    aliases: ['state', 'province', 'region'],
  },
  {
    key: 'postalCode',
    label: 'Postal code',
    aliases: ['postal code', 'zip', 'zip code', 'zipcode', 'postcode'],
  },
  {
    key: 'country',
    label: 'Country',
    aliases: ['country'],
  },
  {
    key: 'phone',
    label: 'Phone',
    aliases: ['phone', 'phone number', 'telephone', 'main phone'],
  },
  {
    key: 'phoneExt',
    label: 'Phone ext',
    aliases: ['phone ext', 'extension', 'ext', 'phone extension'],
  },
  {
    key: 'phoneType',
    label: 'Phone type',
    aliases: ['phone type'],
  },
  {
    key: 'email',
    label: 'Email',
    aliases: ['email', 'e-mail', 'email address'],
  },
  {
    key: 'fax',
    label: 'Fax',
    aliases: ['fax', 'fax number'],
  },
  {
    key: 'website',
    label: 'Website',
    aliases: ['website', 'url', 'web', 'web site'],
  },
  {
    key: 'taxId',
    label: 'Tax ID',
    aliases: ['tax id', 'taxid', 'ein', 'tin'],
  },
  {
    key: 'openedOn',
    label: 'Opened on',
    aliases: ['opened on', 'opened', 'open date', 'opening date'],
  },
  {
    key: 'clinicType',
    label: 'Clinic type',
    aliases: ['clinic type'],
  },
  {
    key: 'squareFootage',
    label: 'Square footage',
    aliases: ['square footage', 'sq ft', 'sqft', 'square feet'],
  },
  {
    key: 'treatmentRoomCount',
    label: 'Treatment rooms',
    aliases: ['treatment rooms', 'treatment room count', 'rooms', 'room count'],
  },
  {
    key: 'internalCode',
    label: 'Internal code',
    aliases: ['internal code', 'code', 'site code', 'location code'],
  },
  {
    key: 'timeZone',
    label: 'Time zone',
    aliases: ['time zone', 'timezone', 'tz'],
  },
  {
    key: 'tenure',
    label: 'Tenure',
    aliases: ['tenure'],
  },
  {
    key: 'hasMortgage',
    label: 'Has mortgage',
    aliases: ['has mortgage', 'mortgage'],
  },
  {
    key: 'occupiedSince',
    label: 'Occupied since',
    aliases: ['occupied since', 'occupancy date'],
  },
  {
    key: 'operatingSchedule',
    label: 'Operating schedule',
    aliases: ['operating schedule', 'schedule'],
  },
  {
    key: 'operationalStatus',
    label: 'Operational status',
    aliases: ['operational status', 'status', 'ops status'],
  },
  {
    key: 'acquiredDate',
    label: 'Acquired date',
    aliases: ['acquired date', 'acquired', 'acquisition date'],
  },
  {
    key: 'operatingUnit',
    label: 'Operating unit',
    aliases: [
      'operating unit',
      'operatingUnit',
      'op unit',
      'ou',
      'region',
      'market',
      'division',
    ],
    help: 'Operating unit slug, code, or name within the practice',
  },
  {
    key: 'locationTags',
    label: 'Location tags',
    aliases: ['location tags', 'locationTags', 'tags', 'tag'],
    help: 'Comma- or semicolon-separated tag slugs or names (replaces all tags when present)',
  },
  {
    key: 'practice',
    label: 'Practice',
    aliases: ['practice', 'practice slug', 'owner practice', 'owner'],
    help: 'Practice slug when the batch spans multiple practices',
  },
]

export const LOCATION_IMPORT_FIELD_BY_KEY = new Map(
  LOCATION_IMPORT_FIELDS.map((f) => [f.key, f]),
)
