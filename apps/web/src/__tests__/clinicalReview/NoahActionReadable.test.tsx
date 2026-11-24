import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { NoahActionReadable } from '@/components/clinicalReview/NoahActionReadable'
import type { NoahActionReadableResponse, NoahReadableNotDisplayedReason } from '@quiver/types'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

const readableHook = vi.hoisted(() => vi.fn())

vi.mock('@/hooks/useNoahClinicalReview', () => ({
  useNoahActionReadable: (...args: unknown[]) => readableHook(...args),
}))

const webSrc = path.resolve(__dirname, '../..')

function state(overrides: Record<string, unknown> = {}) {
  return {
    data: undefined,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
    ...overrides,
  }
}

function withData(outcome: NoahActionReadableResponse['outcome']) {
  readableHook.mockImplementation((...args: unknown[]) =>
    args[2] === true ? state({ data: { captureSlug: 'capslug', outcome } }) : state(),
  )
}

function open() {
  render(<NoahActionReadable patientSlug="patslug" captureSlug="capslug" />)
  fireEvent.click(screen.getByRole('button', { name: 'Show readable view' }))
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) return name === '__tests__' ? [] : sourceFiles(full)
    return /\.(ts|tsx)$/.test(name) ? [full] : []
  })
}

describe('Noah readable view', () => {
  it('starts collapsed and does not query until the clinician opens it', () => {
    readableHook.mockImplementation(() => state())
    render(<NoahActionReadable patientSlug="patslug" captureSlug="capslug" />)
    expect(readableHook).toHaveBeenLastCalledWith('patslug', 'capslug', false)
    const toggle = screen.getByRole('button', { name: 'Show readable view' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(readableHook).toHaveBeenLastCalledWith('patslug', 'capslug', true)
    expect(screen.getByRole('button', { name: 'Hide readable view' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
  })

  it('shows loading and then an error with retry', () => {
    readableHook.mockImplementation(() => state({ isLoading: true }))
    const { unmount } = render(<NoahActionReadable patientSlug="patslug" captureSlug="capslug" />)
    fireEvent.click(screen.getByRole('button', { name: 'Show readable view' }))
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    unmount()

    const refetch = vi.fn()
    readableHook.mockImplementation(() => state({ isError: true, refetch }))
    open()
    expect(screen.getByRole('alert')).toHaveTextContent('The readable view could not be loaded.')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(refetch).toHaveBeenCalled()
  })

  it('renders a table with a caption, column headers, units and the row cap', () => {
    withData({
      kind: 'view',
      family: 'admittance',
      title: 'Admittance, right ear',
      sections: [
        {
          kind: 'table',
          title: 'Test table',
          columns: [
            { id: 'ear', label: 'Ear side' },
            { id: 'level', label: 'Level' },
          ],
          rows: [
            [
              { kind: 'text', text: 'Left' },
              { kind: 'level', text: '40', unit: { kind: 'recorded', text: 'HL' } },
            ],
            [
              { kind: 'text', text: 'Long test text', shortened: true },
              { kind: 'level', text: '45', unit: { kind: 'missing' } },
            ],
            [
              { kind: 'empty' },
              { kind: 'level', text: '50', unit: { kind: 'unrecognized', text: 'TestUnit' } },
            ],
          ],
          truncated: { shown: 3, total: 9 },
        },
      ],
      notShown: { unregistered: 0, unparsed: 0 },
    })
    open()
    const table = screen.getByRole('table', { name: 'Test table' })
    const headers = within(table).getAllByRole('columnheader')
    expect(headers.map((header) => header.textContent)).toEqual(['Ear side', 'Level'])
    for (const header of headers) expect(header).toHaveAttribute('scope', 'col')
    expect(within(table).getByText('HL')).toBeInTheDocument()
    expect(within(table).getByText('Unit missing')).toBeInTheDocument()
    expect(within(table).getByText('TestUnit Unit unrecognized')).toBeInTheDocument()
    expect(within(table).getByText('(shortened)')).toBeInTheDocument()
    expect(screen.getByText('Showing 3 of 9 rows.')).toBeInTheDocument()
  })

  it('renders fields, the Encrypted notice from its enum, and the not-shown counts', () => {
    withData({
      kind: 'view',
      family: 'hearing_instrument_fitting',
      title: 'Hearing instrument fitting, left ear',
      sections: [
        { kind: 'notice', notice: 'encrypted_part' },
        {
          kind: 'fields',
          title: 'Test fields',
          rows: [{ label: 'Test label', cell: { kind: 'text', text: 'Test value' } }],
        },
      ],
      notShown: { unregistered: 3, unparsed: 1 },
    })
    open()
    expect(
      screen.getByText(
        'Encrypted. Part of this record is stored in a private section Quiver does not read.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByText('Test label')).toBeInTheDocument()
    expect(screen.getByText('Test value')).toBeInTheDocument()
    expect(screen.getByText('3 recorded fields are not shown.')).toBeInTheDocument()
    expect(screen.getByText('1 recorded value could not be read.')).toBeInTheDocument()
  })

  it('points an existing surface at the clinical chart with a link and shows the type title', () => {
    withData({
      kind: 'view',
      family: 'existing_surface',
      title: 'Audiogram',
      sections: [{ kind: 'pointer', surface: 'audiogram' }],
      notShown: { unregistered: 0, unparsed: 0 },
    })
    render(
      <MemoryRouter>
        <NoahActionReadable
          patientSlug="patslug"
          captureSlug="capslug"
          chartPath="/clinical-review/patslug"
        />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Show readable view' }))
    expect(screen.getByText('Audiogram')).toBeInTheDocument()
    expect(
      screen.getByText('Shown on the audiogram chart and speech table in the clinical chart.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open clinical chart' })).toHaveAttribute(
      'href',
      '/clinical-review/patslug',
    )
  })

  it.each<[NoahReadableNotDisplayedReason, string]>([
    ['no_view_for_record', 'Not displayed. This record type has no clinician view yet.'],
    ['parse_rejected', 'Not displayed. This record could not be read.'],
    ['unparsed', 'Not displayed. This record could not be read.'],
    [
      'encrypted_only',
      'Encrypted. The manufacturer stored this record in a private section Quiver does not read.',
    ],
    ['empty', 'Not displayed. No fields Quiver can show.'],
  ])('shows the Not displayed sentence for %s', (reason, text) => {
    withData({ kind: 'not_displayed', reason })
    open()
    expect(screen.getByText(text)).toBeInTheDocument()
  })
})

describe('Noah readable view boundaries', () => {
  const readableComponents = [
    'NoahActionReadable',
    'NoahReadableTable',
    'NoahNotDisplayedRow',
    'NoahPatientRecordCard',
  ]

  it('is mounted only by the Noah patient page, never by the chart, Bullseye or measure views', () => {
    const allowed = new Set([
      'components/clinicalReview/NoahPatientDetail.tsx',
      'components/clinicalReview/NoahActionReadable.tsx',
    ])
    for (const file of sourceFiles(webSrc)) {
      const relative = path.relative(webSrc, file).split(path.sep).join('/')
      const source = readFileSync(file, 'utf8')
      for (const name of readableComponents) {
        if (relative.endsWith(`/${name}.tsx`)) continue
        if (source.includes(`clinicalReview/${name}'`)) expect(allowed).toContain(relative)
      }
    }
  })

  it('keeps one record tree: only the QVR-210 panel reads the tree route', () => {
    for (const file of sourceFiles(path.join(webSrc, 'components'))) {
      const relative = path.relative(webSrc, file).split(path.sep).join('/')
      const source = readFileSync(file, 'utf8')
      if (source.includes('useNoahActionTree')) {
        expect(relative).toBe('components/clinicalReview/NoahRecordTree.tsx')
      }
    }
  })

  it('adds no View JSON control to the Noah tab', () => {
    for (const name of [...readableComponents, 'NoahPatientDetail', 'NoahRecordTree']) {
      const source = readFileSync(
        path.join(webSrc, 'components/clinicalReview', `${name}.tsx`),
        'utf8',
      )
      expect(source).not.toMatch(/RawPayload|rawPayload|View JSON/)
    }
  })
})
