import { LocationSizeSelector } from '@/components/valuation/LocationSizeSelector'
import { StorageInspectorButton } from '@/components/valuation/StorageInspectorButton'
import { ValuationLocationProvider } from '@/contexts/ValuationLocationContext'
import { Outlet } from 'react-router-dom'

/** Location context + toolbar (location size + View storage) once for all `/valuation/*` pages. */
export function ValuationOutlet() {
  return (
    <ValuationLocationProvider>
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4">
          <LocationSizeSelector />
          <StorageInspectorButton />
        </div>
        <Outlet />
      </div>
    </ValuationLocationProvider>
  )
}
