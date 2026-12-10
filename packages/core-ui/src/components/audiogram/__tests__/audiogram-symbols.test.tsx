import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { AudiogramSymbolKind } from '../audg-data.js'
import { AudiogramSymbol } from '../audiogram-symbols.js'

const KINDS: AudiogramSymbolKind[] = [
  'ac_right_circle',
  'ac_right_triangle',
  'ac_left_cross',
  'ac_left_square',
  'bc_right_bracket',
  'bc_right_bracket_masked',
  'bc_left_bracket',
  'bc_left_bracket_masked',
  'sf',
  'sf_masked',
  'sf_aided',
  'sf_aided_masked',
  'binaural',
  'binaural_masked',
  'binaural_bc',
  'binaural_bc_masked',
  'binaural_sf',
  'binaural_sf_masked',
  'binaural_sf_aided',
  'binaural_sf_aided_masked',
  'unknown_circle',
  'unknown_cross',
  'unknown_square',
]

describe('AudiogramSymbol', () => {
  it('draws each kind, including masked/aided SF, distinct binaural conductions, and aided AC badge', () => {
    for (const kind of KINDS) {
      const { container, unmount } = render(
        <svg>
          <AudiogramSymbol cx={10} cy={10} color="#000" kind={kind} />
        </svg>,
      )
      expect(container.querySelector('g')).not.toBeNull()
      if (
        kind === 'sf' ||
        kind === 'sf_masked' ||
        kind === 'binaural_sf' ||
        kind === 'binaural_sf_masked'
      ) {
        expect(container.querySelector('text')?.textContent).toBe('S')
      }
      if (
        kind === 'sf_aided' ||
        kind === 'sf_aided_masked' ||
        kind === 'binaural_sf_aided' ||
        kind === 'binaural_sf_aided_masked'
      ) {
        expect(container.querySelector('text')?.textContent).toBe('A')
      }
      if (kind === 'binaural_bc' || kind === 'binaural_bc_masked') {
        expect(container.querySelector('text')?.textContent).toBe('B')
      }
      if (kind === 'binaural' || kind === 'binaural_masked') {
        expect(container.querySelector('polygon')).not.toBeNull()
      }
      if (kind.endsWith('_masked') && !kind.startsWith('bc_')) {
        expect(container.querySelector('[data-masked-modifier="true"]')).not.toBeNull()
      }
      unmount()
    }

    const aidedAc = render(
      <svg>
        <AudiogramSymbol cx={10} cy={10} color="#FF0000" kind="ac_right_circle" aided />
      </svg>,
    )
    expect(aidedAc.container.querySelector('[data-aided-modifier="true"]')?.textContent).toBe('A')
    aidedAc.unmount()
  })

  it('draws CNT, DNT, NM, and Unrecognized as status markers without a no-response arrow', () => {
    for (const label of ['CNT', 'DNT', 'NM', 'Unrecognized']) {
      const { container, unmount } = render(
        <svg>
          <AudiogramSymbol
            cx={10}
            cy={20}
            color="#000"
            kind="status_marker"
            label={label}
            noResponse
          />
        </svg>,
      )
      expect(container.querySelector('text')?.textContent).toBe(label)
      expect(container.querySelector('line')).toBeNull()
      unmount()
    }
    const unlabeled = render(
      <svg>
        <AudiogramSymbol cx={4} cy={4} color="#111" kind="status_marker" />
      </svg>,
    )
    expect(unlabeled.container.querySelector('text')?.textContent).toBe('Unrecognized')
    unlabeled.unmount()
  })

  it('QVR-271: draws unmasked bone conduction as < / > chevrons distinct from masked [ / ] brackets, offset across the gridline', () => {
    const renderPath = (kind: AudiogramSymbolKind, offsetBc = true) => {
      const { container, unmount } = render(
        <svg>
          <AudiogramSymbol cx={20} cy={10} color="#000" kind={kind} offsetBc={offsetBc} />
        </svg>,
      )
      const path = container.querySelector('path')
      const attrs = {
        d: path?.getAttribute('d'),
        linecap: path?.getAttribute('stroke-linecap'),
        linejoin: path?.getAttribute('stroke-linejoin'),
      }
      unmount()
      return attrs
    }

    const rightUnmasked = renderPath('bc_right_bracket')
    const rightMasked = renderPath('bc_right_bracket_masked')
    const leftUnmasked = renderPath('bc_left_bracket')
    const leftMasked = renderPath('bc_left_bracket_masked')

    // Unmasked BC uses 2-segment chevrons (< left of gridline for right ear, > right of gridline for left ear, ±5px offset -> 2px inner clearance).
    expect(rightUnmasked.d).toBe('M 18 3 L 12 10 L 18 17')
    expect(leftUnmasked.d).toBe('M 22 3 L 28 10 L 22 17')
    expect(rightUnmasked.linecap).toBe('round')
    expect(leftUnmasked.linecap).toBe('round')

    // Masked BC reserves 3-segment square brackets ([ left of gridline for right ear, ] right of gridline for left ear).
    expect(rightMasked.d).toBe('M 18 3 L 12 3 L 12 17 L 18 17')
    expect(leftMasked.d).toBe('M 22 3 L 28 3 L 28 17 L 22 17')
    expect(rightMasked.linecap).toBe('square')
    expect(leftMasked.linecap).toBe('square')

    // Legends disable BC horizontal offset to stay centered.
    expect(renderPath('bc_right_bracket', false).d).toBe('M 23 3 L 17 10 L 23 17')
    expect(renderPath('bc_left_bracket', false).d).toBe('M 17 3 L 23 10 L 17 17')

    expect(rightUnmasked.d).not.toBe(rightMasked.d)
    expect(leftUnmasked.d).not.toBe(leftMasked.d)
  })

  it('draws a no-response arrow for a left and a right mark', () => {
    const left = render(
      <svg>
        <AudiogramSymbol cx={10} cy={10} color="#000" kind="ac_left_cross" noResponse />
      </svg>,
    )
    expect(left.container.querySelector('line')).not.toBeNull()
    left.unmount()
    const right = render(
      <svg>
        <AudiogramSymbol cx={10} cy={10} color="#000" kind="ac_right_circle" noResponse />
      </svg>,
    )
    expect(right.container.querySelector('line')).not.toBeNull()
    right.unmount()

    // Sound-field NR arrows orient down-right for left ear and down-left for right ear.
    const sfLeft = render(
      <svg>
        <AudiogramSymbol cx={20} cy={10} color="#0000FF" kind="sf" earSide="left" noResponse />
      </svg>,
    )
    expect(sfLeft.container.querySelector('line[data-no-response-arrow="left"]')).not.toBeNull()
    sfLeft.unmount()

    const sfRight = render(
      <svg>
        <AudiogramSymbol cx={20} cy={10} color="#FF0000" kind="sf" earSide="right" noResponse />
      </svg>,
    )
    expect(sfRight.container.querySelector('line[data-no-response-arrow="right"]')).not.toBeNull()
  })
})
