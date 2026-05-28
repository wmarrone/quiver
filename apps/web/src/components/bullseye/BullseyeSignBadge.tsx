import type { BullseyeSign } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { cn } from '@quiver/core-ui/lib/utils'

const SIGN_BADGE_CLASS: Record<'over' | 'under', string> = {
  over: 'border-pink-200 bg-pink-500/15 text-pink-700 dark:border-pink-800 dark:bg-pink-500/20 dark:text-pink-300',
  under:
    'border-violet-200 bg-violet-500/15 text-violet-700 dark:border-violet-800 dark:bg-violet-500/20 dark:text-violet-300',
}

type BullseyeSignBadgeProps = {
  sign: BullseyeSign | null | undefined
  className?: string
}

export function BullseyeSignBadge({ sign, className }: BullseyeSignBadgeProps) {
  if (sign == null || sign === 'perfect') return <>—</>

  return (
    <Badge
      variant="outline"
      className={cn('text-xs capitalize', SIGN_BADGE_CLASS[sign], className)}
    >
      {sign}
    </Badge>
  )
}
