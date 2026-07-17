import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@quiver/core-ui/components/ui/accordion'
import { Card, CardContent } from '@quiver/core-ui/components/ui/card'

export function ArchimedesMethodDetails() {
  return (
    <Card>
      <CardContent className="px-4 py-0">
        <Accordion type="single" collapsible>
          <AccordionItem value="method" className="border-0">
            <AccordionTrigger className="py-3 text-sm font-semibold hover:no-underline">
              How the engine works
            </AccordionTrigger>
            <AccordionContent className="text-muted-foreground flex flex-col gap-2.5 text-sm">
              <p>
                <span className="text-foreground font-medium">Monthly engine.</span> Inputs are
                normalized to months. Annual figures convert (existing-patient time ÷12, annual
                decline → monthly equivalent); repurchase is already monthly.
              </p>
              <p>
                <span className="text-foreground font-medium">Capacity is the constraint.</span>{' '}
                Each month, provider minutes are allocated in order: existing-patient maintenance,
                repurchase fittings, then new-patient acquisition. Surplus demand shows up as wasted
                opportunities when the schedule is full.
              </p>
              <p>
                <span className="text-foreground font-medium">Revenue &amp; payer mix.</span>{' '}
                Private-pay and TPA opportunities are separate counts. Private buyers earn ATP; TPA
                fittings earn the fitting fee plus add-ons. Both draw on the same capacity.
              </p>
              <p>
                <span className="text-foreground font-medium">Database dynamics.</span> Each month
                the active database loses patients to decline and gains new buyers, so a growing
                database tightens capacity for new acquisition over time.
              </p>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </CardContent>
    </Card>
  )
}
