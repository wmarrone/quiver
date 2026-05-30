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

export interface UserItem {
  name: string
  email: string
  avatar: string
}

export interface AppShellConfig {
  navMain: NavMainItem[]
  user: UserItem
  /** Sidebar group label above main nav (default: Platform). */
  navMainGroupLabel?: string
}
