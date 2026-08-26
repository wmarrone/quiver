import { vcpPlansPaths } from '@/lib/vcpPlansPaths'
import { Navigate, useLocation } from 'react-router-dom'

export default function VcpPlannerRoute() {
  const { pathname } = useLocation()
  const { listPath } = vcpPlansPaths(pathname)
  return <Navigate to={listPath} replace />
}
