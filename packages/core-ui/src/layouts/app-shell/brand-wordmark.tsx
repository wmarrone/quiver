import { cn } from '@quiver/core-ui/lib/utils'

interface BrandWordmarkProps {
  markup: string
  className?: string
}

export function BrandWordmark({ markup, className }: BrandWordmarkProps) {
  return (
    <span
      role="img"
      aria-label="Arrow Audiology"
      className={cn(
        'inline-block text-white [&>svg]:h-9 [&>svg]:w-auto sm:[&>svg]:h-11',
        className,
      )}
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  )
}
