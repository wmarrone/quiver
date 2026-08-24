import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AppShell } from '../AppShell'
import { SidebarMenuButton, SidebarProvider } from '../../../components/ui/sidebar'

describe('AppShell accessibility', () => {
  it('exposes a skip link targeting main content', () => {
    render(
      <MemoryRouter>
        <Routes>
          <Route
            element={
              <AppShell
                config={{
                  navGroups: [],
                  user: { name: 'Test', email: 't@example.com', avatar: '' },
                }}
              />
            }
          >
            <Route index element={<div>Page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )

    const skip = screen.getByRole('link', { name: 'Skip to main content' })
    expect(skip).toHaveAttribute('href', '#main-content')
    expect(document.getElementById('main-content')).toBeTruthy()
    expect(document.getElementById('main-content')?.tagName).toBe('MAIN')
  })

  it('marks the sidebar as operator tone when requested', () => {
    render(
      <MemoryRouter>
        <Routes>
          <Route
            element={
              <AppShell
                tone="operator"
                config={{
                  navGroups: [],
                  user: { name: 'Test', email: 't@example.com', avatar: '' },
                }}
              />
            }
          >
            <Route index element={<div>Page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )

    expect(document.querySelector('[data-shell-tone="operator"]')).toBeTruthy()
    expect(document.querySelector('[data-sidebar="content"]')).toHaveClass('pb-24')
  })

  it('does not mark the sidebar as operator by default', () => {
    render(
      <MemoryRouter>
        <Routes>
          <Route
            element={
              <AppShell
                config={{
                  navGroups: [],
                  user: { name: 'Test', email: 't@example.com', avatar: '' },
                }}
              />
            }
          >
            <Route index element={<div>Page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )

    expect(document.querySelector('[data-shell-tone="operator"]')).toBeNull()
    // Still clears the impersonation peeker when acting as a customer org.
    expect(document.querySelector('[data-sidebar="content"]')).toHaveClass('pb-24')
  })
})
describe('SidebarMenuButton aria-current', () => {
  it('sets aria-current=page on active asChild links', () => {
    render(
      <SidebarProvider>
        <SidebarMenuButton asChild isActive>
          <a href="/patients">Patients</a>
        </SidebarMenuButton>
      </SidebarProvider>,
    )
    expect(screen.getByRole('link', { name: 'Patients' })).toHaveAttribute('aria-current', 'page')
  })

  it('does not set aria-current on inactive links', () => {
    render(
      <SidebarProvider>
        <SidebarMenuButton asChild isActive={false}>
          <a href="/invoices">Invoices</a>
        </SidebarMenuButton>
      </SidebarProvider>,
    )
    expect(screen.getByRole('link', { name: 'Invoices' })).not.toHaveAttribute('aria-current')
  })
})
