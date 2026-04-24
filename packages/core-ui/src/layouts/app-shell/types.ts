import type { ReactNode } from "react";

export interface NavSubItem {
  title: string;
  url: string;
}

export interface NavMainItem {
  title: string;
  url: string;
  icon?: ReactNode;
  isActive?: boolean;
  items?: NavSubItem[];
}

export interface NavProjectItem {
  name: string;
  url: string;
  icon: ReactNode;
}

export interface TeamItem {
  name: string;
  logo: ReactNode;
  plan: string;
}

export interface UserItem {
  name: string;
  email: string;
  avatar: string;
}

export interface AppShellConfig {
  teams: TeamItem[];
  navMain: NavMainItem[];
  navProjects: NavProjectItem[];
  user: UserItem;
}
