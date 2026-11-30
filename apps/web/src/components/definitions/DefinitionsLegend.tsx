import { cn } from '@quiver/core-ui/lib/utils'
import {
  COLUMN_ORDER,
  KIND_DOT_CLASS,
  KIND_LABEL,
  LEGEND_SWATCH_CLASS,
  PROVISIONAL_DOT_CLASS,
} from './definitionTokens'

export function DefinitionsLegend() {
  return (
    <section
      aria-label="Map legend"
      className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs"
    >
      {COLUMN_ORDER.map((kind) => (
        <span key={kind} className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={cn('inline-block size-2 rounded-full', KIND_DOT_CLASS[kind])}
          />
          {KIND_LABEL[kind]}
        </span>
      ))}
      <span className="inline-flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className={cn('inline-block size-2 rounded-full', PROVISIONAL_DOT_CLASS)}
        />
        Provisional (pending SME)
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className={cn('inline-block size-3 rounded-[3px] border', LEGEND_SWATCH_CLASS.upstream)}
        />
        Depends on (upstream)
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className={cn('inline-block size-3 rounded-[3px] border', LEGEND_SWATCH_CLASS.downstream)}
        />
        Feeds (downstream)
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className={cn('inline-block size-3 rounded-[3px] border', LEGEND_SWATCH_CLASS.broken)}
        />
        Breaks if missing
      </span>
    </section>
  )
}
