'use client'

import { useXAxisScale, useYAxisScale } from 'recharts'

import type { AudiogramSpeechDot, AudiogramSpeechThresholdPoint } from './audg-data.js'
import { clampAudiogramDbHl } from './audg-data.js'

const FREQ_AXIS_ID = 'audiogram-frequency'
const DB_AXIS_ID = 'audiogram-intensity'

export type AudiogramSpeechDotsLayerProps = {
  speechDots?: AudiogramSpeechDot[]
  speechThresholdCurve?: AudiogramSpeechThresholdPoint[]
}

function AudiogramSpeechDotsContent({
  speechDots = [],
  speechThresholdCurve,
}: Required<Pick<AudiogramSpeechDotsLayerProps, 'speechDots'>> &
  Pick<AudiogramSpeechDotsLayerProps, 'speechThresholdCurve'>) {
  const xScale = useXAxisScale(FREQ_AXIS_ID)
  const yScale = useYAxisScale(DB_AXIS_ID)

  if (xScale == null || yScale == null) {
    return null
  }

  if (
    speechDots.length === 0 &&
    (speechThresholdCurve == null || speechThresholdCurve.length === 0)
  ) {
    return null
  }

  const thresholdPoints =
    speechThresholdCurve != null
      ? speechThresholdCurve
          .map((pt) => {
            const x = xScale(pt.frequencyHz)
            const y = yScale(clampAudiogramDbHl(pt.levelDbHl))
            if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) return null
            return `${x},${y}`
          })
          .filter((p): p is string => p != null)
      : []

  return (
    <g aria-hidden className="audiogram-speech-dots">
      {thresholdPoints.length >= 2 ? (
        <polyline
          points={thresholdPoints.join(' ')}
          fill="none"
          stroke="currentColor"
          strokeOpacity={0.45}
          strokeWidth={1.5}
          strokeDasharray="6 4"
          className="text-foreground"
        />
      ) : null}
      {speechDots.map((dot, index) => {
        const x = xScale(dot.frequencyHz)
        const y = yScale(clampAudiogramDbHl(dot.levelDbHl))
        if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) return null
        return (
          <circle
            key={`speech-dot-${dot.frequencyHz}-${index}`}
            cx={x}
            cy={y}
            r={3}
            fill={dot.audible ? 'rgb(16 185 129 / 0.85)' : 'rgb(148 163 184 / 0.45)'}
          />
        )
      })}
    </g>
  )
}

/** In-coordinate count-the-dots overlay; must be rendered inside AudiogramChart LineChart. */
export function AudiogramSpeechDotsLayer({
  speechDots = [],
  speechThresholdCurve,
}: AudiogramSpeechDotsLayerProps) {
  if (
    speechDots.length === 0 &&
    (speechThresholdCurve == null || speechThresholdCurve.length === 0)
  ) {
    return null
  }

  return (
    <AudiogramSpeechDotsContent
      speechDots={speechDots}
      speechThresholdCurve={speechThresholdCurve}
    />
  )
}
