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

/** One app (major feature / tool set) in the sidebar header app switcher. */
export interface AppSwitcherItem {
  name: string
  logo: ReactNode
  /** Secondary line (e.g. environment or short description). */
  plan: string
  /** When set with other apps that also have `route`, the switcher drives navigation (react-router). */
  route?: string
}

export interface UserItem {
  name: string
  email: string
  avatar: string
}

export interface AppShellConfig {
  /** Apps shown in the top-of-sidebar app switcher (sidebar header). */
  apps: AppSwitcherItem[]
  /** Label above the app list in the dropdown (default: Apps). */
  appSwitcherMenuLabel?: string
  /** Trailing row in the app menu: custom label, default "Add app", or `null` to hide. */
  appSwitcherAddLabel?: string | null
  navMain: NavMainItem[]
  user: UserItem
  /** Sidebar group label above main nav (default: Platform). */
  navMainGroupLabel?: string
}
