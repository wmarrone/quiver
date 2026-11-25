import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Button } from '@quiver/core-ui/components/ui/button'
import { usePresenterOptional } from './PresenterProvider'

/**
 * The patient on screen changed while a display session was open (AC-42). The wall is already
 * blank. The provider chooses: end the session, or go back to the session's patient.
 */
export function PatientChangeDialog() {
  const p = usePresenterOptional()
  if (p == null) return null
  return (
    <Dialog open={p.patientChangePending}>
      <DialogContent showCloseButton={false} onEscapeKeyDown={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>You are on a different patient</DialogTitle>
          <DialogDescription>
            The display is on the welcome screen so the first patient&apos;s information is not left
            on screen. End the display session, or go back to continue it.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={p.returnToPatient}>
            Return to patient
          </Button>
          <Button type="button" onClick={() => void p.confirmPatientChange()}>
            End session
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
