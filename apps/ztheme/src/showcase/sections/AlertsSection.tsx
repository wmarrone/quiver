import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { AlertCircleIcon, CheckCircleIcon, InfoIcon, TriangleAlertIcon } from 'lucide-react'
import { DemoGrid } from './ButtonsSection'

export function AlertsSection() {
  return (
    <div className="flex flex-col gap-6">
      <DemoGrid label="Variants">
        <Alert>
          <InfoIcon />
          <AlertTitle>Info</AlertTitle>
          <AlertDescription>Your subscription renews on July 1, 2026.</AlertDescription>
        </Alert>

        <Alert variant="destructive">
          <AlertCircleIcon />
          <AlertTitle>Destructive</AlertTitle>
          <AlertDescription>Your session expired. Please log in again.</AlertDescription>
        </Alert>

        {/* Success using quiver palette */}
        <Alert className="dark:bg-green-50/8 border-green-400 bg-stone-50 text-green-800 dark:border-green-50/20 dark:text-green-300 [&>svg]:text-green-600">
          <CheckCircleIcon />
          <AlertTitle>Success</AlertTitle>
          <AlertDescription className="text-green-800 dark:text-green-400">
            Your changes have been saved successfully.
          </AlertDescription>
        </Alert>

        {/* Warning using quiver palette */}
        <Alert className="border-amber-600/20 bg-amber-500/10 text-amber-800 dark:text-amber-300 [&>svg]:text-amber-600">
          <TriangleAlertIcon />
          <AlertTitle>Warning</AlertTitle>
          <AlertDescription className="text-amber-700 dark:text-amber-400">
            This action cannot be undone. Proceed carefully.
          </AlertDescription>
        </Alert>
      </DemoGrid>
    </div>
  )
}
