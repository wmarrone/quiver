import type { ReactNode } from 'react'

export interface NavSubItem {
  title: string
  url: string
}

export interface NavMainItem {
  title: string
  url: string
  icon?: ReactNode
  isActive?: boolean
  items?: NavSubItem[]
}

export interface NavGroup {
  label?: string
  items: NavMainItem[]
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
