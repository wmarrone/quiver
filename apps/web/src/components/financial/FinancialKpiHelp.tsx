import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@quiver/core-ui/components/ui/tooltip'
import { MarkdownView } from '@quiver/core-ui/components/markdown'
import { definitionById, FINANCIAL_KPI_ENTRY_IDS, FINANCIAL_KPI_HELP } from '@quiver/definitions'
import type { FinancialKpiLedgerKind } from '@quiver/types'
import { CircleHelp } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

export type FinancialKpiMetric = FinancialKpiLedgerKind

export function FinancialKpiHelp({ metric }: { metric: FinancialKpiMetric }) {
  const [open, setOpen] = useState(false)
  const id = FINANCIAL_KPI_ENTRY_IDS[metric]
  const help = FINANCIAL_KPI_HELP[id]
  if (help == null) return null
  const copy = { title: help.title, summary: definitionById(id).plainLanguage, text: help.text }

  return (
    <>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground size-6 shrink-0"
              onClick={() => setOpen(true)}
              aria-label={copy.title}
            >
              <CircleHelp className="size-3.5" aria-hidden />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{copy.title}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[min(90vh,640px)] min-h-0 min-w-0 max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
          <DialogHeader className="min-w-0 shrink-0 space-y-2 px-6 pt-6">
            <DialogTitle>{copy.title}</DialogTitle>
            <DialogDescription className="wrap-break-word text-pretty">
              {copy.summary}
            </DialogDescription>
          </DialogHeader>
          <div className="text-muted-foreground min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden px-6 pb-4 text-sm leading-relaxed">
            <MarkdownView
              className="text-muted-foreground [&_strong]:text-foreground"
              markdown={copy.text}
            />
            <p>
              <Link className="underline" to={`/definitions#${FINANCIAL_KPI_ENTRY_IDS[metric]}`}>
                Full definition
              </Link>
            </p>
          </div>
          <DialogFooter showCloseButton className="mx-0 mb-0 shrink-0 border-t px-6 pb-6 pt-4" />
        </DialogContent>
      </Dialog>
    </>
  )
}
