import { VcpCalculatorGrid } from '@/components/vcp/VcpCalculatorGrid'

export function VcpCalculatorView() {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">VCP Calculator</h1>
      <VcpCalculatorGrid />
    </div>
  )
}
