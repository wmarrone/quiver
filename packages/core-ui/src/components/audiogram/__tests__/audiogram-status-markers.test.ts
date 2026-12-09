import { describe, expect, it } from 'vitest'
import type { AudiogramChartSeries } from '../audg-data.js'
import { buildAudiogramStatusMarkerLayout } from '../audiogram-status-markers.js'

describe('buildAudiogramStatusMarkerLayout', () => {
  it('returns an empty layout when there are no status markers', () => {
    expect(buildAudiogramStatusMarkerLayout([], [])).toEqual({
      stripMarkers: [],
      maxRowsPerFrequency: 0,
      summaryGroups: [],
    })
  })

  it('orders ears Right, Left, Binaural, Other, deduplicates curves, and merges comfort markers', () => {
    const series: AudiogramChartSeries[] = [
      {
        key: 'left-ac',
        label: 'Left AC',
        earSide: 'left',
        stimulusOutput: 'AC',
        color: '#0000FF',
        points: [
          {
            frequencyHz: 1000,
            levelDb: null,
            status: 'NotMeasurable',
            masked: false,
            noResponse: false,
            symbolKind: 'status_marker',
            statusLabel: 'NM',
          },
          {
            frequencyHz: 0,
            levelDb: null,
            status: 'NotMeasurable',
            masked: false,
            noResponse: false,
            symbolKind: 'status_marker',
            statusLabel: 'NM',
          },
        ],
      },
      {
        key: 'right-sf-aided',
        label: 'Right SF (aided)',
        earSide: 'right',
        stimulusOutput: 'SF',
        hearingInstrumentCondition: 'Aided1',
        color: '#FF0000',
        points: [
          {
            frequencyHz: 1000,
            levelDb: null,
            status: 'NotMeasurable',
            masked: false,
            noResponse: false,
            symbolKind: 'status_marker',
            statusLabel: 'NM',
          },
        ],
      },
      {
        key: 'right-bc',
        label: 'Right BC',
        earSide: 'right',
        stimulusOutput: 'BC',
        color: '#FF0000',
        points: [
          {
            frequencyHz: 1000,
            levelDb: null,
            status: 'NotMeasurable',
            masked: false,
            noResponse: false,
            symbolKind: 'status_marker',
            statusLabel: 'NM',
          },
          {
            frequencyHz: 1000,
            levelDb: null,
            status: 'NotMeasurable',
            masked: false,
            noResponse: false,
            symbolKind: 'status_marker',
            statusLabel: 'NM',
          },
        ],
      },
      {
        key: 'binaural-other',
        label: 'Binaural',
        earSide: 'binaural',
        color: '#333333',
        points: [
          {
            frequencyHz: 1000,
            levelDb: null,
            status: 'DidNotTest',
            masked: false,
            noResponse: false,
            symbolKind: 'status_marker',
            statusLabel: 'DNT',
          },
        ],
      },
      {
        key: 'unknown-blank',
        label: '',
        earSide: 'unknown',
        color: 42 as unknown as string,
        points: [
          {
            frequencyHz: 1000,
            levelDb: null,
            status: 'Unrecognized',
            masked: false,
            noResponse: false,
            symbolKind: 'status_marker',
          },
        ],
      },
    ]

    const layout = buildAudiogramStatusMarkerLayout(series, [
      {
        frequencyHz: 1000,
        earSide: 'right',
        color: '#FF0000',
        curveTag: 'MCL',
        statusLabel: 'NM',
      },
      {
        frequencyHz: 0,
        earSide: 'left',
        color: '#0000FF',
        curveTag: 'UCL',
        statusLabel: 'DNT',
      },
    ])

    expect(layout.maxRowsPerFrequency).toBe(4)
    expect(layout.stripMarkers.map((m) => [m.earSide, m.statusLabel, m.rowIndex])).toEqual([
      ['right', 'NM', 0],
      ['left', 'NM', 1],
      ['binaural', 'DNT', 2],
      ['unknown', 'Unrecognized', 3],
    ])
    expect(layout.summaryGroups[0]?.entries[0]?.curves).toEqual(['SF (aided)', 'BC', 'MCL'])
    expect(layout.summaryGroups[0]?.entries[2]?.earLabel).toBe('Binaural')
    expect(layout.summaryGroups[0]?.entries[3]).toMatchObject({
      earLabel: 'Other',
      curves: ['Tone'],
      statusLabel: 'Unrecognized',
      color: '#000000',
    })
  })
})
