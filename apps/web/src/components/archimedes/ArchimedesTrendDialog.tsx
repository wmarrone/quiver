import { TrendLineChart, type TrendLineChartPoint } from '@quiver/core-ui/components/charts'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'

export type ArchimedesTrendDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  data: TrendLineChartPoint[]
  valueLabel: string
  secondaryValueLabel?: string
  secondaryFormatTooltipValue?: (value: number) => string
  secondarySharesLeftAxis?: boolean
}

export function ArchimedesTrendDialog({
  open,
  onOpenChange,
  title,
  description,
  data,
  valueLabel,
  secondaryValueLabel,
  secondaryFormatTooltipValue,
  secondarySharesLeftAxis,
}: ArchimedesTrendDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(90vh,640px)] min-w-0 max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="min-w-0 shrink-0 space-y-2 px-6 pt-6">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="text-pretty break-words">{description}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          <TrendLineChart
            data={data}
            valueLabel={valueLabel}
            secondaryValueLabel={secondaryValueLabel}
            secondaryFormatTooltipValue={secondaryFormatTooltipValue}
            secondarySharesLeftAxis={secondarySharesLeftAxis}
          />
        </div>
        <DialogFooter showCloseButton className="mx-0 mb-0 shrink-0 border-t px-6 pb-6 pt-4" />
      </DialogContent>
    </Dialog>
  )
}
