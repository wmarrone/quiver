import { LOCATION_IMPORT_FIELDS } from '@/components/import/importConfigs/locations'
import { PasteImportPage } from '@/components/import/PasteImportPage'

export default function OperationalLocationsImportRoute() {
  return (
    <PasteImportPage
      kind="locations"
      title="Import locations"
      description="Paste spreadsheet rows to create or update practice locations."
      fields={LOCATION_IMPORT_FIELDS}
      backHref="/operational/locations"
      backLabel="Locations"
    />
  )
}
