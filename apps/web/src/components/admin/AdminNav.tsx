import { cn } from '@quiver/core-ui/lib/utils'
import { Building2, Fingerprint, Users } from 'lucide-react'
import { NavLink } from 'react-router-dom'

const linkClass =
  'text-muted-foreground hover:text-foreground flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors'
const activeClass = 'bg-muted text-foreground'

export function AdminNav() {
  return (
    <nav className="flex flex-col gap-1 p-2">
      <NavLink
        to="/admin/orgs"
        className={({ isActive }) => cn(linkClass, isActive && activeClass)}
        end
      >
        <Building2 className="size-4" />
        Organizations
      </NavLink>
      <NavLink
        to="/admin/auth-domains"
        className={({ isActive }) => cn(linkClass, isActive && activeClass)}
      >
        <Fingerprint className="size-4" />
        Auth Domains
      </NavLink>
      <NavLink
        to="/admin/users"
        className={({ isActive }) => cn(linkClass, isActive && activeClass)}
      >
        <Users className="size-4" />
        Users
      </NavLink>
    </nav>
  )
}
