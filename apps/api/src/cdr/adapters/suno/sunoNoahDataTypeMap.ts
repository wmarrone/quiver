export type NoahRoutingTarget = 'measure' | 'device' | 'skip'

export type NoahDataTypeRoute = {
  target: NoahRoutingTarget
  typeCode?: string
  classCode?: string
  /** When true, type 126 may route to SPCH if payload looks like speech test. */
  speechProfileHeuristic?: boolean
}

const SKIP_TYPES = new Set([256, 257, 259])

const MEASURE_ROUTES: ReadonlyMap<number, Omit<NoahDataTypeRoute, 'target'>> = new Map([
  [1, { typeCode: 'AUDG', classCode: 'DIAG' }],
  [3, { typeCode: 'REMS', classCode: 'VERI' }],
  [4, { typeCode: 'REMS', classCode: 'VERI' }],
  [16, { typeCode: 'TYMP', classCode: 'DIAG' }],
  [125, { typeCode: 'SPCH', classCode: 'DIAG' }],
  [126, { typeCode: 'SPCH', classCode: 'DIAG', speechProfileHeuristic: true }],
  [137, { typeCode: 'USLG', classCode: 'MNTR' }],
])

const DEVICE_TYPES = new Set([129, 130, 131, 132, 133])

function isPersonalProfileAction(actionDescription: string | null | undefined): boolean {
  if (actionDescription == null) return false
  const lower = actionDescription.toLowerCase()
  return lower.includes('personal profile')
}

export function routeSunoNoahDataType(
  dataType: number,
  actionDescription?: string | null,
): NoahDataTypeRoute {
  if (SKIP_TYPES.has(dataType)) {
    return { target: 'skip' }
  }
  if (DEVICE_TYPES.has(dataType)) {
    return { target: 'device' }
  }
  const measure = MEASURE_ROUTES.get(dataType)
  if (measure != null) {
    if (dataType === 126 && isPersonalProfileAction(actionDescription)) {
      return { target: 'skip' }
    }
    return { target: 'measure', ...measure }
  }
  return { target: 'skip' }
}

export function isNoahDeviceDataType(dataType: number): boolean {
  return DEVICE_TYPES.has(dataType)
}

export function isNoahFittingDataType(dataType: number): boolean {
  return DEVICE_TYPES.has(dataType)
}

export function isNoahMeasureDataType(dataType: number): boolean {
  return routeSunoNoahDataType(dataType).target === 'measure'
}
