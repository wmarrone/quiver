import { render } from '@testing-library/react'
import type { BullseyeComputeResponse } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { BullseyeMeasurementsTable } from '../BullseyeMeasurementsTable'

function makeComputeResponse(withConverted: boolean): BullseyeComputeResponse {
  return {
    inputLevelDbSpl: 65,
    targetRemUnit: 'gain',
    frequencies: [1000, 4000],
    measurements: {
      audiogram: {
        left: { '1000': 30, '4000': 26 },
        right: { '1000': 42, '4000': null },
      },
      targetRem: {
        left: { '1000': 12, '4000': 18 },
        right: { '1000': 14, '4000': null },
      },
      actualRem: {
        left: { '1000': 11, '4000': 17 },
        right: { '1000': 13, '4000': null },
      },
      reugGain: {
        left: { '1000': 1, '4000': 2 },
        right: { '1000': 1, '4000': null },
      },
      reagGain: {
        left: { '1000': 12, '4000': 19 },
        right: { '1000': 14, '4000': null },
      },
      reurSpl: {
        left: { '1000': null, '4000': null },
        right: { '1000': null, '4000': null },
      },
      rearSpl: {
        left: { '1000': null, '4000': null },
        right: { '1000': null, '4000': null },
      },
      ...(withConverted
        ? {
            audiogramConverted: {
              left: { '4000': 'ansi_s3_6' },
              right: { '1000': 'device' },
            },
          }
        : {}),
    },
    perFrequency: {
      '1000': {
        normalizedWeight: 0.5,
        left: { diff: -1, absError: 1, wtError: 0.5, sign: 'under' },
        right: { diff: -1, absError: 1, wtError: 0.5, sign: 'under' },
      },
      '4000': {
        normalizedWeight: 0.5,
        left: { diff: -1, absError: 1, wtError: 0.5, sign: 'under' },
        right: { diff: null, absError: null, wtError: null, sign: null },
      },
    },
    bands: {
      low: {
        name: 'Low',
        minHz: 250,
        maxHz: 750,
        over: 0,
        under: 0,
        total: 0,
        selectedError: null,
      },
      mid: {
        name: 'Mid',
        minHz: 1000,
        maxHz: 2000,
        over: 0,
        under: 1,
        total: 1,
        selectedError: 'under',
      },
      high: {
        name: 'High',
        minHz: 3000,
        maxHz: 8000,
        over: 0,
        under: 0.5,
        total: 0.5,
        selectedError: 'under',
      },
    },
    highlight: { bandId: 'mid', sign: 'under', ring: 1, totalError: 1 },
    chart: { rings: 3, breakpoints: [5, 10] },
  }
}

describe('BullseyeMeasurementsTable', () => {
  it('QVR-75-AC25: converted audiogram cells carry the converted marker and label', () => {
    const { container, rerender } = render(
      <BullseyeMeasurementsTable result={makeComputeResponse(true)} />,
    )

    expect(container.textContent).toContain('Audiogram (dB HL)')
    const s36Cell = container.querySelector('[data-converted-audiogram-cell="ansi_s3_6"]')
    const deviceCell = container.querySelector('[data-converted-audiogram-cell="device"]')
    expect(s36Cell).not.toBeNull()
    expect(deviceCell).not.toBeNull()
    expect(s36Cell?.getAttribute('aria-label')).toBe('26.0, converted from dB SPL (ANSI S3.6-2025)')
    expect(deviceCell?.getAttribute('aria-label')).toBe('42.0, converted from dB SPL (device)')
    expect(container.querySelector('[data-converted-audiogram-legend]')?.textContent).toContain(
      'converted from dB SPL',
    )

    // Measured-only audiogram cells omit converted markers and legend
    rerender(<BullseyeMeasurementsTable result={makeComputeResponse(false)} />)
    expect(container.querySelector('[data-converted-audiogram-cell]')).toBeNull()
    expect(container.querySelector('[data-converted-audiogram-legend]')).toBeNull()
  })
})
