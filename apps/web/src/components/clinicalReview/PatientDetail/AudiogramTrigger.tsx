import { AudiogramDialog, hasPlottableAudiogram } from '@quiver/core-ui/components/audiogram'
import { Button } from '@quiver/core-ui/components/ui/button'
import { useState, type ReactNode } from 'react'

type AudiogramTriggerProps = {
  data: unknown
  description: ReactNode
}

export function AudiogramTrigger({ data, description }: AudiogramTriggerProps) {
  const [open, setOpen] = useState(false)

  if (!hasPlottableAudiogram(data)) {
    return null
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        View audiogram
      </Button>
      <AudiogramDialog open={open} onOpenChange={setOpen} data={data} description={description} />
    </>
  )
}
