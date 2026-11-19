'use client'

import {
  AUDIOGRAM_DISPLAY_KEY_IDS,
  AUDIOGRAM_DISPLAY_LEGEND_LABELS,
  type AudiogramDisplayKey,
  type AudiogramDisplayKeyId,
  type AudiogramDisplayPresence,
} from './audiogram-display-key.js'

export type AudiogramDisplayLegendProps = {
  present: AudiogramDisplayPresence
  displayKey: AudiogramDisplayKey
  onToggle: (id: AudiogramDisplayKeyId) => void
}

export function AudiogramDisplayLegend({
  present,
  displayKey,
  onToggle,
}: AudiogramDisplayLegendProps) {
  const ids = AUDIOGRAM_DISPLAY_KEY_IDS.filter((id) => present[id])
  if (ids.length === 0) return null
  return (
    <div role="group" aria-label="Audiogram display" className="mt-3 flex flex-wrap gap-2">
      {ids.map((id) => (
        <button
          key={id}
          type="button"
          aria-pressed={displayKey[id]}
          className="border-border rounded-full border px-2 py-1 text-xs"
          onClick={() => onToggle(id)}
        >
          {AUDIOGRAM_DISPLAY_LEGEND_LABELS[id]}
        </button>
      ))}
    </div>
  )
}
