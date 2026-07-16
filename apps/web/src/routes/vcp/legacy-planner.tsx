import { VcpPlannerView } from '@/components/vcp/VcpPlannerView'

/** Equilibrium-engine VCP Planner (legacy), gated by `vcp.planner`. */
export default function VcpLegacyPlannerRoute() {
  return <VcpPlannerView legacy />
}
