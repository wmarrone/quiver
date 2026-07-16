import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { AlertCircleIcon, CheckCircleIcon, InfoIcon, TriangleAlertIcon } from 'lucide-react'
import { DemoGrid } from './ButtonsSection'

export function AlertsSection() {
  return (
    <div className="flex flex-col gap-6">
      <DemoGrid label="Semantic variants">
        <Alert variant="info">
          <InfoIcon />
          <AlertTitle>Info</AlertTitle>
          <AlertDescription>Your subscription renews on July 1, 2026.</AlertDescription>
        </Alert>

        <Alert variant="destructive">
          <AlertCircleIcon />
          <AlertTitle>Danger</AlertTitle>
          <AlertDescription>Your session expired. Please log in again.</AlertDescription>
        </Alert>

        <Alert variant="success">
          <CheckCircleIcon />
          <AlertTitle>Success</AlertTitle>
          <AlertDescription>Your changes have been saved successfully.</AlertDescription>
        </Alert>

        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertTitle>Warning</AlertTitle>
          <AlertDescription>This action cannot be undone. Proceed carefully.</AlertDescription>
        </Alert>
      </DemoGrid>
    </div>
  )
}
