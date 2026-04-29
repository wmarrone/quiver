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

export interface NavProjectItem {
  name: string
  url: string
  icon: ReactNode
}

/** One entry in the top-of-sidebar switcher (app / product area). */
export interface TeamItem {
  name: string
  logo: ReactNode
  /** Secondary line (e.g. environment or short description). */
  plan: string
}

export interface UserItem {
  name: string
  email: string
  avatar: string
}

export interface AppShellConfig {
  /** Entries for the top switcher between apps (sidebar header). */
  teams: TeamItem[]
  /** Label above the switcher list in the dropdown (default: Apps). */
  featureSetSwitcherMenuLabel?: string
  /** Trailing row in the switcher menu: custom label, default "Add app", or `null` to hide. */
  featureSetSwitcherAddLabel?: string | null
  navMain: NavMainItem[]
  navProjects: NavProjectItem[]
  user: UserItem
  /** Sidebar group label above main nav (default: Platform). */
  navMainGroupLabel?: string
}
