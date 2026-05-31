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

export interface AppShellConfig {
  navGroups: NavGroup[]
  user: UserItem
}
