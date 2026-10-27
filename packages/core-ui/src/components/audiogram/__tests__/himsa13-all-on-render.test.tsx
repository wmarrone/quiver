import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { projectAudgFromHimsa } from '../../../../../../apps/api/src/cdr/adapters/suno/audgHimsaProject'
import { AudiogramChart } from '../audiogram-chart.js'
import { installAudiogramResizeObserver } from './installAudiogramResizeObserver.js'

const standInXml = (
  import.meta as unknown as {
    glob: (
      pattern: string,
      options: { query: string; import: string; eager: boolean },
    ) => Record<string, string>
  }
).glob('../../../../../../apps/api/src/cdr/adapters/suno/__tests__/himsa13/records/HIMSA*.xml', {
  query: '?raw',
  import: 'default',
  eager: true,
})

function elementToValue(el: Element): unknown {
  const children = [...el.children]
  const record: Record<string, unknown> = {}
  for (const attr of el.attributes) record[`@${attr.name}`] = attr.value
  if (children.length === 0) {
    const text = el.textContent?.trim() ?? ''
    return Object.keys(record).length === 0 ? text : { ...record, '#text': text }
  }
  const groups = new Map<string, Element[]>()
  for (const child of children) {
    const list = groups.get(child.localName) ?? []
    list.push(child)
    groups.set(child.localName, list)
  }
  for (const [name, list] of groups) {
    const values = list.map((child) => elementToValue(child))
    record[name] = values.length === 1 ? values[0] : values
  }
  return record
}

function projectXml(xml: string) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml')
  const root = doc.documentElement
  if (root.localName !== 'HIMSAAudiometricStandard') return null
  return projectAudgFromHimsa(
    { HIMSAAudiometricStandard: elementToValue(root) as Record<string, unknown> },
    'unknown',
  )
}

const SYNTHETIC = {
  noahStandardVersion: '500',
  ears: [
    {
      earSide: 'right' as const,
      stimulusOutput: 'AC' as const,
      tonePoints: [
        { frequencyHz: 500, levelDb: 20, status: 'Normal' as const, masked: false },
        { frequencyHz: 1000, levelDb: 30, status: 'NoResponse' as const, masked: false },
        { frequencyHz: 2000, levelDb: 40, status: 'CouldNotTest' as const, masked: false },
        { frequencyHz: 3000, status: 'DidNotTest' as const, masked: false },
        { frequencyHz: 4000, status: 'NotMeasurable' as const, masked: false },
      ],
    },
  ],
  mostComfortableLevel: [
    {
      earSide: 'left' as const,
      stimulusOutput: 'AC' as const,
      tonePoints: [{ frequencyHz: 1000, levelDb: 40, status: 'Normal' as const, masked: false }],
    },
  ],
  uncomfortableLevel: [
    {
      earSide: 'right' as const,
      stimulusOutput: 'AC' as const,
      tonePoints: [{ frequencyHz: 1000, levelDb: 80, status: 'Normal' as const, masked: false }],
    },
  ],
  speechReception: [{ earSide: 'right' as const, points: [{ stimulusLevelDb: 40 }] }],
  speechDiscrimination: [
    { earSide: 'left' as const, points: [{ scorePercent: 80, stimulusLevelDb: 55 }] },
  ],
  speechMostComfortableLevel: [{ earSide: 'left' as const, points: [{ stimulusLevelDb: 43 }] }],
  speechUncomfortableLevel: [{ earSide: 'right' as const, points: [{ stimulusLevelDb: 90 }] }],
  weber: {
    earSide: 'binaural' as const,
    points: [{ frequencyHz: 1000, lateralization: 'left' as const }],
  },
}

describe('HIMSA stand-in audiogram render', () => {
  beforeEach(() => {
    installAudiogramResizeObserver()
  })

  it('QVR-68-AC7: thirty-one stand-ins and synthetic measures render', () => {
    const files = Object.entries(standInXml)
    expect(files).toHaveLength(31)
    for (const [file, xml] of files) {
      expect(typeof xml).toBe('string')
      const projected = projectXml(xml)
      const view = render(<AudiogramChart audg={projected ?? undefined} />)
      view.unmount()
      expect(projected?.mostComfortableLevel, file).toBeUndefined()
      expect(projected?.speechMostComfortableLevel, file).toBeUndefined()
      expect(projected?.speechUncomfortableLevel, file).toBeUndefined()
    }

    const view = render(<AudiogramChart audg={SYNTHETIC} />)
    expect(view.container.querySelector('[data-comfort-glyph="M"]')).not.toBeNull()
    expect(view.container.querySelector('[data-comfort-glyph="U"]')).not.toBeNull()
    expect(view.container.textContent).toContain('CNT')
    expect(view.container.textContent).toContain('DNT')
    expect(view.container.textContent).toContain('NM')
    expect(view.container.textContent).toContain('43')
    expect(view.container.textContent).toContain('90')
    expect(view.container.textContent).toContain('Left')
    expect(view.container.textContent).toContain('No response')
  }, 20_000)
})
