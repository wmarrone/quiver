import { Button } from '@quiver/core-ui/components/ui/button'
import { LineChart } from 'lucide-react'

export function ArchimedesTrendButton({
  onClick,
  disabled,
  ariaLabel,
}: {
  onClick: () => void
  disabled?: boolean
  ariaLabel: string
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className="text-muted-foreground size-5 shrink-0"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
    >
      <LineChart className="size-3.5" aria-hidden />
    </Button>
  )
}
