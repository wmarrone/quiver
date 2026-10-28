import { describe, expect, it } from 'vitest'
import type { AudiogramChartPoint, AudiogramChartSeries } from '../audg-data.js'
import {
  AUDIOGRAM_CHART_MARGIN,
  findNearestPlottedPoint,
  frequencyToPlotX,
  levelToPlotY,
  plotPointToScreen,
} from '../audiogram-chart-utils.js'

function point(overrides: Partial<AudiogramChartPoint> = {}): AudiogramChartPoint {
  return {
    frequencyHz: 1000,
    levelDb: 40,
    status: 'Normal',
    masked: false,
    symbolKind: 'ac_left_cross',
    noResponse: false,
    ...overrides,
  }
}

function series(points: AudiogramChartPoint[]): AudiogramChartSeries[] {
  return [
    {
      key: 'left-ac',
      label: 'Left AC',
      earSide: 'left',
      color: '#111111',
      points,
    },
  ]
}

describe('audiogram chart geometry', () => {
  it('clamps a frequency below the domain to the left edge', () => {
    expect(frequencyToPlotX(10, 200, 48)).toBe(frequencyToPlotX(125, 200, 48))
    expect(levelToPlotY(-10, 200, 28)).toBe(28)
    const screen = plotPointToScreen(1000, 40, 200, 200, AUDIOGRAM_CHART_MARGIN)
    expect(screen.x).toBeGreaterThan(AUDIOGRAM_CHART_MARGIN.left)
    expect(screen.y).toBeGreaterThan(AUDIOGRAM_CHART_MARGIN.top)
  })

  it('returns null when the plot has no area', () => {
    const rows = series([point()])
    expect(findNearestPlottedPoint(rows, 10, 10, 0, 100)).toBeNull()
    expect(findNearestPlottedPoint(rows, 10, 10, 100, -1)).toBeNull()
  })

  it('skips a status marker that sits on the pointer and keeps the farther threshold', () => {
    const plotWidth = 400
    const plotHeight = 400
    const target = plotPointToScreen(1000, 40, plotWidth, plotHeight, AUDIOGRAM_CHART_MARGIN)
    const hit = findNearestPlottedPoint(
      series([
        point({
          symbolKind: 'status_marker',
          levelDb: 40,
          status: 'CouldNotTest',
          statusLabel: 'CNT',
        }),
        point({ frequencyHz: 1000, levelDb: 44, status: 'Normal' }),
      ]),
      target.x,
      target.y,
      plotWidth,
      plotHeight,
    )
    expect(hit?.frequencyHz).toBe(1000)
    expect(hit?.levelDb).toBe(44)
    expect(hit?.status).toBe('Normal')
  })

  it('skips status markers and points with no level', () => {
    const hit = findNearestPlottedPoint(
      series([
        point({ symbolKind: 'status_marker', levelDb: 90, statusLabel: 'CNT' }),
        point({ frequencyHz: 2000, levelDb: null }),
      ]),
      80,
      80,
      400,
      400,
    )
    expect(hit).toBeNull()
  })

  it('picks the closer threshold and drops the internal score', () => {
    const plotWidth = 400
    const plotHeight = 400
    const target = plotPointToScreen(1000, 40, plotWidth, plotHeight, AUDIOGRAM_CHART_MARGIN)
    const hit = findNearestPlottedPoint(
      series([
        point({ frequencyHz: 2000, levelDb: 45 }),
        point({ frequencyHz: 1000, levelDb: 40, masked: true, status: 'NoResponse' }),
      ]),
      target.x + 1,
      target.y + 1,
      plotWidth,
      plotHeight,
    )
    expect(hit?.frequencyHz).toBe(1000)
    expect(hit?.levelDb).toBe(40)
    expect(hit?.masked).toBe(true)
    expect(hit?.status).toBe('NoResponse')
    expect(hit).not.toHaveProperty('score')
  })

  it('ignores a point outside the octave, decibel, or pixel window', () => {
    const plotWidth = 400
    const plotHeight = 400
    const target = plotPointToScreen(1000, 40, plotWidth, plotHeight, AUDIOGRAM_CHART_MARGIN)
    expect(
      findNearestPlottedPoint(
        series([point({ frequencyHz: 8000, levelDb: 40 })]),
        target.x,
        target.y,
        plotWidth,
        plotHeight,
      ),
    ).toBeNull()
    expect(
      findNearestPlottedPoint(
        series([point({ frequencyHz: 1000, levelDb: 80 })]),
        target.x,
        target.y,
        plotWidth,
        plotHeight,
      ),
    ).toBeNull()
    const wide = 4000
    const far = plotPointToScreen(1000, 40, wide, plotHeight, AUDIOGRAM_CHART_MARGIN)
    const neighbor = plotPointToScreen(1200, 40, wide, plotHeight, AUDIOGRAM_CHART_MARGIN)
    expect(Math.hypot(neighbor.x - far.x, neighbor.y - far.y)).toBeGreaterThan(32)
    expect(
      findNearestPlottedPoint(
        series([point({ frequencyHz: 1200, levelDb: 40 })]),
        far.x,
        far.y,
        wide,
        plotHeight,
      ),
    ).toBeNull()
  })
})
