import type { ReactNode } from 'react'

export interface NavSubItem {
  title: string
  url: string
  /**
   * When true, highlight only on an exact path match (not prefix).
   * Useful for list roots like `/admin/orgs` that would otherwise stay
   * active on every `/admin/orgs/:slug/...` child page.
   */
  matchEnd?: boolean
}

export interface NavMainItem {
  title: string
  url: string
  icon?: ReactNode
  isActive?: boolean
  /**
   * When true, highlight only on an exact path match (not prefix).
   * Useful for list roots like `/admin/orgs` that would otherwise stay
   * active on every `/admin/orgs/:slug/...` child page.
   */
  matchEnd?: boolean
  items?: NavSubItem[]
}

export type NavGroupSurface = 'org-context'

export interface NavGroup {
  label?: string
  items: NavMainItem[]
  /**
   * When true, render a horizontal rule above this group.
   * Used to visually separate contextual (e.g. org-detail) nav from the
   * shell's normal nav when both are shown together.
   */
  separatorBefore?: boolean
  /**
   * Paints this group (and consecutive siblings with the same surface) as a
   * night-100 band on the operator sidebar — used for `/admin/orgs/:slug`.
   */
  surface?: NavGroupSurface
}

export interface UserItem {
  name: string
  email: string
  avatar: string
}

/** Membership / “Working as” options for the account menu. */
export interface OrgSwitcherOption {
  id: string
  label: string
  description?: string
}

/** Active org for the account menu. With one option, UI shows a static label; with multiple, a switcher. */
export interface OrgSwitcherConfig {
  activeId: string
  options: readonly OrgSwitcherOption[]
  onSelect: (id: string) => void
  pending?: boolean
}

export interface AppShellConfig {
  navGroups: NavGroup[]
  user: UserItem
}
