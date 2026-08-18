import {
  Building2,
  Headphones,
  Landmark,
  Network,
  Stethoscope,
  type LucideIcon,
} from 'lucide-react'
import type { OrgTypeKey } from '@quiver/types'

const ICON_BY_KEY: Record<OrgTypeKey, LucideIcon> = {
  platform: Building2,
  investor: Landmark,
  network: Network,
  support_service: Headphones,
  aud_practice: Stethoscope,
  ent_practice: Stethoscope,
}

export function orgTypeIcon(key: string): LucideIcon {
  return ICON_BY_KEY[key as OrgTypeKey] ?? Building2
}
