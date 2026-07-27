import {
  Callout,
  CalloutDescription,
  CalloutHeader,
  CalloutTitle,
} from '@quiver/core-ui/components/ui/callout'
import {
  AlertCircleIcon,
  CheckCircleIcon,
  InfoIcon,
  Lightbulb,
  TriangleAlertIcon,
} from 'lucide-react'
import { DemoGrid } from './ButtonsSection'

export function CalloutsSection() {
  return (
    <div className="flex flex-col gap-6">
      <DemoGrid label="Semantic variants">
        <Callout variant="default">
          <CalloutHeader>
            <Lightbulb />
            <CalloutTitle>Suggested actions</CalloutTitle>
          </CalloutHeader>
          <CalloutDescription>
            White surface with info border — default for persistent guidance beside charts or forms.
          </CalloutDescription>
        </Callout>

        <Callout variant="info">
          <CalloutHeader>
            <InfoIcon />
            <CalloutTitle>Info</CalloutTitle>
          </CalloutHeader>
          <CalloutDescription>
            Info tint fill with matching border when you want a stronger semantic wash.
          </CalloutDescription>
        </Callout>

        <Callout variant="warning">
          <CalloutHeader>
            <TriangleAlertIcon />
            <CalloutTitle>Warning</CalloutTitle>
          </CalloutHeader>
          <CalloutDescription>
            Two sites are shrinking over the horizon — review those scenarios before locking the
            plan.
          </CalloutDescription>
        </Callout>

        <Callout variant="success">
          <CalloutHeader>
            <CheckCircleIcon />
            <CalloutTitle>On track</CalloutTitle>
          </CalloutHeader>
          <CalloutDescription>
            Utilization is within the target band across all sites in this breakout.
          </CalloutDescription>
        </Callout>

        <Callout variant="destructive">
          <CalloutHeader>
            <AlertCircleIcon />
            <CalloutTitle>Needs review</CalloutTitle>
          </CalloutHeader>
          <CalloutDescription>
            One or more sites are significantly above or below the 80% utilization target.
          </CalloutDescription>
        </Callout>
      </DemoGrid>

      <DemoGrid label="Rich body content">
        <Callout className="max-w-md">
          <CalloutHeader>
            <Lightbulb />
            <CalloutTitle>Suggested actions</CalloutTitle>
          </CalloutHeader>
          <ul className="flex flex-col gap-2.5">
            <li className="flex gap-2">
              <CheckCircleIcon className="text-forest mt-0.5 size-3.5 shrink-0" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium leading-snug">
                  Close rate is a top plan lever
                </div>
                <p className="text-muted-foreground mt-0.5 text-xs leading-snug">
                  +10% move is worth ~$80k cum. $ plan-wide.
                </p>
              </div>
            </li>
            <li className="flex gap-2">
              <TriangleAlertIcon className="text-warning mt-0.5 size-3.5 shrink-0" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium leading-snug">2 sites are shrinking</div>
                <p className="text-muted-foreground mt-0.5 text-xs leading-snug">
                  Open those sites in Calculator and stress-test levers.
                </p>
              </div>
            </li>
          </ul>
        </Callout>
      </DemoGrid>
    </div>
  )
}
