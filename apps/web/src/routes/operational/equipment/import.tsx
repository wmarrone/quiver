import { EQUIPMENT_IMPORT_FIELDS } from '@/components/import/importConfigs/equipment'
import { PasteImportPage } from '@/components/import/PasteImportPage'

type OperationalEquipmentImportRouteProps = {
  category: 'audiology' | 'business'
}

export default function OperationalEquipmentImportRoute({
  category,
}: OperationalEquipmentImportRouteProps) {
  const title =
    category === 'audiology' ? 'Import audiology equipment' : 'Import business equipment'
  const backHref = `/operational/equipment/${category}`
  const backLabel = category === 'audiology' ? 'Audiology equipment' : 'Business equipment'

  return (
    <PasteImportPage
      kind="equipment"
      title={title}
      description="Paste spreadsheet rows to create or update equipment assets."
      fields={EQUIPMENT_IMPORT_FIELDS}
      backHref={backHref}
      backLabel={backLabel}
      lockedCategory={category}
    />
  )
}
