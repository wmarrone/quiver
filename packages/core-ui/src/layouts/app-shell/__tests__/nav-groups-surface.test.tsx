import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SidebarProvider } from '../../../components/ui/sidebar'
import { TooltipProvider } from '../../../components/ui/tooltip'
import { clusterNavGroups } from '../clusterNavGroups'
import { NavGroups } from '../nav-main'

describe('clusterNavGroups', () => {
  it('keeps consecutive org-context groups in one cluster', () => {
    const clusters = clusterNavGroups([
      { label: 'Acme', surface: 'org-context', items: [] },
      { label: 'Administration', surface: 'org-context', items: [] },
      { label: 'Admin', separatorBefore: true, items: [] },
    ])
    expect(clusters).toHaveLength(2)
    expect(clusters[0]?.surface).toBe('org-context')
    expect(clusters[0]?.groups.map((g) => g.label)).toEqual(['Acme', 'Administration'])
    expect(clusters[1]?.surface).toBeUndefined()
    expect(clusters[1]?.groups.map((g) => g.label)).toEqual(['Admin'])
  })
})

describe('NavGroups org-context surface', () => {
  it('wraps only org-context groups in the lighter surface', () => {
    render(
      <MemoryRouter>
        <TooltipProvider>
        <SidebarProvider>
          <nav>
            <NavGroups
              groups={[
                {
                  label: 'Acme',
                  surface: 'org-context',
                  items: [{ title: 'Overview', url: '/admin/orgs/acme' }],
                },
                {
                  label: 'Admin',
                  separatorBefore: true,
                  items: [{ title: 'Organizations', url: '/admin/orgs' }],
                },
              ]}
            />
          </nav>
        </SidebarProvider>
        </TooltipProvider>
      </MemoryRouter>,
    )

    const surface = document.querySelector('[data-nav-surface="org-context"]')
    expect(surface).toBeTruthy()
    expect(surface).toHaveTextContent('Overview')
    expect(surface).not.toHaveTextContent('Organizations')
    expect(screen.getByRole('link', { name: 'Organizations' })).toBeInTheDocument()
  })
})
