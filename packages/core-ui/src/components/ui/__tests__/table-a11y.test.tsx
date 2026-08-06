import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../table'

describe('Table accessibility', () => {
  let overflow = false

  beforeEach(() => {
    overflow = false
    vi.stubGlobal(
      'ResizeObserver',
      class {
        callback: ResizeObserverCallback
        constructor(cb: ResizeObserverCallback) {
          this.callback = cb
        }
        observe(target: Element) {
          Object.defineProperty(target, 'scrollWidth', {
            configurable: true,
            get: () => (overflow ? 400 : 100),
          })
          Object.defineProperty(target, 'clientWidth', {
            configurable: true,
            get: () => 100,
          })
          Object.defineProperty(target, 'scrollHeight', {
            configurable: true,
            get: () => 100,
          })
          Object.defineProperty(target, 'clientHeight', {
            configurable: true,
            get: () => 100,
          })
          this.callback([], this as unknown as ResizeObserver)
        }
        unobserve() {}
        disconnect() {}
      },
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('renders an sr-only caption from accessibleName and scopes column headers', () => {
    render(
      <Table accessibleName="Patients">
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>Ada</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    )

    expect(screen.getByText('Patients').tagName).toBe('CAPTION')
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('scope', 'col')
  })

  it('makes the scroll region keyboard-focusable only when it overflows', () => {
    const { container, rerender } = render(
      <Table accessibleName="Wide">
        <TableBody>
          <TableRow>
            <TableCell>Cell</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    )

    const scroller = container.querySelector('[data-slot="table-container"] > div')
    expect(scroller).not.toHaveAttribute('role', 'region')
    expect(scroller).not.toHaveAttribute('tabindex')

    overflow = true
    act(() => {
      rerender(
        <Table accessibleName="Wide">
          <TableBody>
            <TableRow>
              <TableCell>Cell</TableCell>
            </TableRow>
          </TableBody>
        </Table>,
      )
    })

    // Remount so ResizeObserver observe runs with overflow=true
    const { container: c2 } = render(
      <Table accessibleName="Wide">
        <TableBody>
          <TableRow>
            <TableCell>Cell</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    )
    const overflowing = c2.querySelector('[data-slot="table-container"] > div')
    expect(overflowing).toHaveAttribute('role', 'region')
    expect(overflowing).toHaveAttribute('tabindex', '0')
    expect(overflowing).toHaveAttribute('aria-label', 'Wide (scrollable)')
  })
})
