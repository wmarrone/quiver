import * as React from 'react'

import { cn } from '@quiver/core-ui/lib/utils'

function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'field-sizing-content border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-ring disabled:bg-input/50 aria-invalid:border-destructive dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 aria-invalid:ring-0 flex min-h-16 w-full rounded-lg border bg-transparent px-2.5 py-2 text-base shadow-none transition-[border-color,color,background-color] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:ring-0 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
        className,
      )}
      {...props}
    />
  )
}

export { Textarea }
