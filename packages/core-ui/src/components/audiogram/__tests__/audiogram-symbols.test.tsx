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
  'binaural',
  'unknown_circle',
  'unknown_cross',
  'unknown_square',
]

describe('AudiogramSymbol', () => {
  it('draws each kind, including the sound-field S and a binaural diamond', () => {
    for (const kind of KINDS) {
      const { container, unmount } = render(
        <svg>
          <AudiogramSymbol cx={10} cy={10} color="#000" kind={kind} />
        </svg>,
      )
      expect(container.querySelector('g')).not.toBeNull()
      if (kind === 'sf') {
        expect(container.querySelector('text')?.textContent).toBe('S')
      }
      if (kind === 'binaural') {
        expect(container.querySelector('polygon')).not.toBeNull()
      }
      unmount()
    }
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

    const convertedSym = render(
      <svg>
        <AudiogramSymbol cx={10} cy={10} color="#00f" kind="ac_left_cross" converted />
      </svg>,
    )
    expect(convertedSym.container.querySelector('[data-audiogram-converted-ring]')).not.toBeNull()
    convertedSym.unmount()

    const statusConverted = render(
      <svg>
        <AudiogramSymbol cx={10} cy={10} color="#00f" kind="status_marker" label="CNT" converted />
      </svg>,
    )
    expect(statusConverted.container.querySelector('[data-audiogram-converted-ring]')).toBeNull()
  })
})
