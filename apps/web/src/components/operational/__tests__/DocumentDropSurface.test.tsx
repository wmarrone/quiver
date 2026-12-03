import { DocumentDropSurface } from '@/components/operational/DocumentDropSurface'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const fileDrag = { dataTransfer: { types: ['Files'], files: [] as File[] } }

describe('DocumentDropSurface', () => {
  it('QVR-180-WEB-06 swallows a file drop outside the surface', () => {
    render(
      <DocumentDropSurface onFiles={() => {}}>
        <p>Inside</p>
      </DocumentDropSurface>,
    )
    expect(fireEvent.drop(document.body, fileDrag)).toBe(false)
  })

  it('QVR-180-WEB-07 keeps the drag state while the pointer crosses a child', () => {
    render(
      <DocumentDropSurface onFiles={() => {}}>
        <div data-testid="child">Child</div>
      </DocumentDropSurface>,
    )
    const surface = screen.getByTestId('document-drop')
    const child = screen.getByTestId('child')
    fireEvent.dragEnter(surface, fileDrag)
    fireEvent.dragEnter(child, fileDrag)
    fireEvent.dragLeave(child, fileDrag)
    expect(surface).toHaveAttribute('data-drag-active', 'true')
  })

  it('does not call onFiles when disabled', () => {
    const onFiles = vi.fn()
    render(
      <DocumentDropSurface disabled onFiles={onFiles}>
        <p>Inside</p>
      </DocumentDropSurface>,
    )
    fireEvent.drop(screen.getByTestId('document-drop'), {
      dataTransfer: {
        types: ['Files'],
        files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })],
      },
    })
    expect(onFiles).not.toHaveBeenCalled()
  })
})
