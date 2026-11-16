const MONTH_KEY = /^\d{4}-\d{2}$/

const OUTPUT_KEYS = new Set([
  'revenuePriv',
  'revenueTpa',
  'unitsPriv',
  'unitsTpa',
  'newBuyersPriv',
  'newBuyersTpa',
  'hoursAvailable',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function guardDrivers(value: unknown): Record<string, number | boolean> | null {
  if (!isRecord(value)) return null
  const out: Record<string, number | boolean> = {}
  for (const [key, child] of Object.entries(value)) {
    if (typeof child === 'number' && Number.isFinite(child)) out[key] = child
    else if (typeof child === 'boolean') out[key] = child
  }
  return out
}

function guardOutputs(value: unknown): Record<string, number | null> | null {
  if (!isRecord(value)) return null
  const out: Record<string, number | null> = {}
  for (const [key, child] of Object.entries(value)) {
    if (!OUTPUT_KEYS.has(key)) continue
    if (typeof child === 'number' && Number.isFinite(child)) out[key] = child
    else if (child === null) out[key] = null
  }
  return out
}

function guardMonth(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value)) return null
  const out: Record<string, unknown> = {}
  if ('drivers' in value) {
    const drivers = guardDrivers(value.drivers)
    if (drivers) out.drivers = drivers
  }
  if ('outputs' in value) {
    const outputs = guardOutputs(value.outputs)
    if (outputs) out.outputs = outputs
  }
  return out
}

export function guardVcpMonthly(value: unknown): unknown {
  if (!isRecord(value)) return null
  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value)) {
    if (!MONTH_KEY.test(key)) continue
    const month = guardMonth(child)
    if (month === null) continue
    out[key] = month
  }
  return out
}
