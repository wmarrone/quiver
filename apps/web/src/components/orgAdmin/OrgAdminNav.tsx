import { cn } from '@quiver/core-ui/lib/utils'
import { MapPin, Users } from 'lucide-react'
import { NavLink } from 'react-router-dom'

const linkClass =
  'text-muted-foreground hover:text-foreground flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors'
const activeClass = 'bg-muted text-foreground'

export function OrgAdminNav() {
  return (
    <nav className="flex flex-col gap-1 p-2">
      <NavLink to="/users" className={({ isActive }) => cn(linkClass, isActive && activeClass)} end>
        <Users className="size-4" />
        Users
      </NavLink>
      <NavLink
        to="/locations"
        className={({ isActive }) => cn(linkClass, isActive && activeClass)}
        end
      >
        <MapPin className="size-4" />
        Locations
      </NavLink>
    </nav>
  )
}
