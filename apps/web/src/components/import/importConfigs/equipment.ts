import type { ImportFieldConfig } from '@/components/import/types'

export const EQUIPMENT_IMPORT_FIELDS: ImportFieldConfig[] = [
  {
    key: 'category',
    label: 'Category',
    aliases: ['category', 'equipment category'],
    required: true,
    help: 'audiology or business',
  },
  {
    key: 'equipmentType',
    label: 'Equipment type',
    aliases: ['equipment type', 'type', 'asset type'],
    required: true,
  },
  {
    key: 'make',
    label: 'Make',
    aliases: ['make', 'manufacturer', 'brand'],
  },
  {
    key: 'model',
    label: 'Model',
    aliases: ['model', 'model number', 'model name'],
  },
  {
    key: 'serialNumber',
    label: 'Serial number',
    aliases: ['serial number', 'serial', 's/n', 'sn'],
  },
  {
    key: 'purchaseCost',
    label: 'Purchase cost',
    aliases: ['purchase cost', 'cost', 'purchase price', 'price'],
    help: 'Dollars',
  },
  {
    key: 'currentValue',
    label: 'Current value',
    aliases: ['current value', 'value', 'book value'],
    help: 'Dollars',
  },
  {
    key: 'purchaseDate',
    label: 'Purchase date',
    aliases: ['purchase date', 'purchased', 'acquired date'],
  },
  {
    key: 'warrantyExpiration',
    label: 'Warranty expiration',
    aliases: ['warranty expiration', 'warranty', 'warranty end', 'warranty expiry'],
  },
  {
    key: 'condition',
    label: 'Condition',
    aliases: ['condition'],
  },
  {
    key: 'isSpare',
    label: 'Is spare',
    aliases: ['is spare', 'spare', 'spare unit'],
  },
  {
    key: 'notes',
    label: 'Notes',
    aliases: ['notes', 'comments', 'description'],
  },
  {
    key: 'calibrationDate',
    label: 'Calibration date',
    aliases: ['calibration date', 'calibrated', 'last calibration'],
    help: 'Audiology only',
  },
  {
    key: 'calibrationDueDate',
    label: 'Calibration due',
    aliases: ['calibration due', 'calibration due date', 'next calibration'],
    help: 'Audiology only',
  },
  {
    key: 'assignedToUserSlug',
    label: 'Assigned to',
    aliases: ['assigned to', 'assignee', 'assigned user', 'user slug'],
  },
  {
    key: 'locations',
    label: 'Locations',
    aliases: ['locations', 'location', 'site', 'sites'],
    help: 'Comma- or semicolon-separated location refs (slug, code, or name)',
  },
  {
    key: 'practice',
    label: 'Practice',
    aliases: ['practice', 'practice slug', 'owner practice', 'owner'],
    help: 'Practice slug when the batch spans multiple practices',
  },
]

export const EQUIPMENT_IMPORT_FIELD_BY_KEY = new Map(
  EQUIPMENT_IMPORT_FIELDS.map((f) => [f.key, f]),
)
