import { Tooltip, TooltipContent, TooltipTrigger } from '@quiver/core-ui/components/ui/tooltip'
import { CircleAlert } from 'lucide-react'
import { buildVcpManualFallbackTooltip } from '@/components/vcp/vcpMetricDataHelpContent'

export function VcpMetricManualFallbackIndicator({ metricLabel }: { metricLabel: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className="inline-flex size-5 shrink-0 items-center justify-center text-amber-600 dark:text-amber-500"
          aria-label={`${metricLabel}: org data unavailable`}
        >
          <CircleAlert className="size-3.5" aria-hidden />
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-sm whitespace-normal text-left leading-snug">
        {buildVcpManualFallbackTooltip(metricLabel)}
      </TooltipContent>
    </Tooltip>
  )
}
