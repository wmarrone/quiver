import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@quiver/core-ui/components/ui/tooltip'

export const BULLSEYE_TARGET_GAIN_LABEL = 'Target Gain (dB)'
export const BULLSEYE_TARGET_GAIN_TOOLTIP = 'NAL-NL2 REIG'

const LABEL_UNIT_SUFFIX_RE = /^(.+?)\s(\([^)]+\))$/

export function splitBullseyeMetricLabel(label: string): { name: string; unit: string | null } {
  const match = label.match(LABEL_UNIT_SUFFIX_RE)
  if (match == null) return { name: label, unit: null }
  return { name: match[1]!, unit: match[2]! }
}

function BullseyeMetricLabelText({
  name,
  unit,
  nameClassName,
}: {
  name: string
  unit: string | null
  nameClassName?: string
}) {
  return (
    <>
      <span className={nameClassName}>{name}</span>
      {unit != null ? (
        <span className="text-muted-foreground text-xs font-normal"> {unit}</span>
      ) : null}
    </>
  )
}

type BullseyeMetricRowLabelProps = {
  label: string
  tooltip?: string
}

export function BullseyeMetricRowLabel({ label, tooltip }: BullseyeMetricRowLabelProps) {
  const { name, unit } = splitBullseyeMetricLabel(label)

  if (tooltip == null) {
    return <BullseyeMetricLabelText name={name} unit={unit} />
  }

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="cursor-help">
            <BullseyeMetricLabelText
              name={name}
              unit={unit}
              nameClassName="underline decoration-dotted underline-offset-2"
            />
          </span>
        </TooltipTrigger>
        <TooltipContent>{tooltip}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
