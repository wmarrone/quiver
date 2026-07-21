import { Outlet } from 'react-router-dom'

/** Layout for all `/admin/orgs/:slug/*` child routes. */
export default function AdminOrgDetailOutlet() {
  return (
    <div className="flex w-full min-w-0 flex-col gap-8 pb-10">
      <Outlet />
    </div>
  )
}
