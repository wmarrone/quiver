import { readFileSync } from 'node:fs'
import path from 'node:path'
import { NoahRecordTree } from '@/components/clinicalReview/NoahRecordTree'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const useNoahActionTree = vi.hoisted(() => vi.fn())

vi.mock('@/hooks/useNoahClinicalReview', () => ({
  useNoahActionTree: (...args: unknown[]) => useNoahActionTree(...args),
}))

const repoRoot = path.resolve(__dirname, '../../../../../')

function idle() {
  return { data: undefined, isLoading: false, isError: false, isFetching: false }
}

describe('Noah record tree panel', () => {
  it('starts collapsed and does not fetch children until expand', () => {
    useNoahActionTree.mockImplementation((...args: unknown[]) => {
      const enabled = args[3] === true
      return enabled
        ? {
            ...idle(),
            data: {
              captureSlug: 'capslug',
              presentation: 'public',
              nodes: [
                { label: 'Child', recordedName: 'Child', unknown: true, value: 'child-marker' },
              ],
            },
          }
        : idle()
    })
    render(
      <NoahRecordTree
        patientSlug="patslug"
        action={{
          captureSlug: 'capslug',
          dataType: 1,
          label: 'Audiogram',
          actionDate: null,
          sessionId: null,
          presentation: 'public',
          outline: [
            {
              label: 'Audiogram',
              recordedName: 'HIMSAAudiometricStandard',
              expandable: true,
              cursor: 'cursor-1',
            },
          ],
        }}
      />,
    )
    expect(screen.queryByText('child-marker')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Expand' })).toBeInTheDocument()
    expect(useNoahActionTree).toHaveBeenCalledWith('patslug', 'capslug', 'cursor-1', false)
    fireEvent.click(screen.getByRole('button', { name: 'Expand' }))
    expect(useNoahActionTree).toHaveBeenCalledWith('patslug', 'capslug', 'cursor-1', true)
    expect(screen.getByText('child-marker')).toBeInTheDocument()
    const lists = screen.getAllByRole('list')
    expect(lists).toHaveLength(2)
    expect(lists[1]).toContainElement(screen.getByText('child-marker'))
    fireEvent.click(screen.getByRole('button', { name: 'Collapse' }))
    expect(screen.queryByText('child-marker')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Expand' })).toBeInTheDocument()
  })

  it('does not render national-identifier or photo identity markers', () => {
    const nationalIdMarker = 'NATIONAL-ID-MARKER-TEST'
    const photoMarker = 'PHOTO-IDENTITY-MARKER-TEST'
    // Server-shaped fixture for a document that had both identity keys: those
    // nodes are omitted, the private slot is an Encrypted node with no body,
    // and only the public Keep node carries a value.
    useNoahActionTree.mockImplementation(() => idle())
    const view = render(
      <NoahRecordTree
        patientSlug="patslug"
        action={{
          captureSlug: 'capslug',
          dataType: 1,
          label: 'Audiogram',
          actionDate: null,
          sessionId: null,
          presentation: 'public',
          outline: [
            { label: 'Encrypted', encrypted: true, expandable: false },
            {
              label: 'Keep',
              recordedName: 'Keep',
              unknown: true,
              expandable: true,
              cursor: 'cursor-keep',
            },
          ],
        }}
      />,
    )
    expect(screen.getByText('Encrypted')).toBeInTheDocument()
    expect(screen.getByText('Keep')).toBeInTheDocument()
    expect(screen.getByText('not labeled yet')).toBeInTheDocument()
    expect(view.container.textContent).not.toContain('Unknown')
    expect(view.container.textContent).not.toContain(nationalIdMarker)
    expect(view.container.textContent).not.toContain(photoMarker)
    expect(view.container.innerHTML).not.toContain(nationalIdMarker)
    expect(view.container.innerHTML).not.toContain(photoMarker)
    expect(screen.queryByText(nationalIdMarker)).not.toBeInTheDocument()
    expect(screen.queryByText(photoMarker)).not.toBeInTheDocument()
  })

  it('renders the shared tree from the patient detail action row', () => {
    const detail = readFileSync(
      path.join(repoRoot, 'apps/web/src/components/clinicalReview/NoahPatientDetail.tsx'),
      'utf8',
    )
    const customer = readFileSync(
      path.join(repoRoot, 'apps/web/src/routes/clinical-review/noah/[patientSlug].tsx'),
      'utf8',
    )
    const admin = readFileSync(
      path.join(
        repoRoot,
        'apps/web/src/routes/admin/orgs/[slug]/clinical-review/noah/[patientSlug].tsx',
      ),
      'utf8',
    )
    const hook = readFileSync(
      path.join(repoRoot, 'apps/web/src/hooks/useNoahClinicalReview.ts'),
      'utf8',
    )
    expect(detail).toContain('NoahRecordTree')
    expect(detail).not.toContain('function PublicTree')
    expect(customer).toContain('NoahPatientDetail')
    expect(admin).toContain('NoahPatientDetail')
    expect(hook).toContain('getNoahActionTree')
    expect(hook).toContain('useClinicalPhiQueryEnabled')
    expect(hook).not.toContain('rawPayload')
  })

  it('does not render the audiogram chart or the speech table', () => {
    const source = readFileSync(
      path.join(repoRoot, 'apps/web/src/components/clinicalReview/NoahRecordTree.tsx'),
      'utf8',
    )
    expect(source).not.toContain('AudiogramChart')
    expect(source).not.toContain('AudiogramSpeechTable')
    expect(source).not.toContain('clipboard')
  })

  it('is not imported by the chart, the speech table, or the display key', () => {
    const files = [
      'packages/core-ui/src/components/audiogram/audiogram-chart.tsx',
      'packages/core-ui/src/components/audiogram/audiogram-speech-table.tsx',
      'packages/core-ui/src/components/audiogram/audiogram-display-key.ts',
      'apps/web/src/components/bullseye/BullseyeChartsPanel.tsx',
      'apps/web/src/components/bullseye/BullseyeMeasurementsTable.tsx',
      'apps/web/src/lib/remMeasureSessions.ts',
    ]
    for (const relative of files) {
      const text = readFileSync(path.join(repoRoot, relative), 'utf8')
      expect(text, relative).not.toContain('NoahRecordTree')
      expect(text, relative).not.toContain('buildNoahRecordTree')
    }
  })
})
