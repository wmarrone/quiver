import { EQUIPMENT_IMPORT_FIELDS } from '@/components/import/importConfigs/equipment'
import { PasteImportPage } from '@/components/import/PasteImportPage'
import { isEquipmentCategoryKey } from '@quiver/types'
import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'

export default function OperationalEquipmentImportRoute() {
  const [params] = useSearchParams()
  const categoryParam = params.get('category')
  const lockedCategory = useMemo(() => {
    if (categoryParam === 'audiology' || categoryParam === 'business') return categoryParam
    if (categoryParam != null && isEquipmentCategoryKey(categoryParam)) {
      return categoryParam as 'audiology' | 'business'
    }
    return undefined
  }, [categoryParam])

  const title =
    lockedCategory === 'audiology'
      ? 'Import audiology equipment'
      : lockedCategory === 'business'
        ? 'Import business equipment'
        : 'Import equipment'

  const backHref =
    lockedCategory === 'business'
      ? '/operational/equipment/business'
      : '/operational/equipment/audiology'

  const backLabel =
    lockedCategory === 'business'
      ? 'Business equipment'
      : lockedCategory === 'audiology'
        ? 'Audiology equipment'
        : 'Equipment'

  return (
    <PasteImportPage
      kind="equipment"
      title={title}
      description="Paste spreadsheet rows to create or update equipment assets."
      fields={EQUIPMENT_IMPORT_FIELDS}
      backHref={backHref}
      backLabel={backLabel}
      lockedCategory={lockedCategory}
    />
  )
}
