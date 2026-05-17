import {
  Building2,
  Handshake,
  Headphones,
  Landmark,
  Network,
  ShoppingCart,
  Stethoscope,
  type LucideIcon,
} from 'lucide-react'
import type { OrgTypeKey } from '@quiver/types'

const ICON_BY_KEY: Record<OrgTypeKey, LucideIcon> = {
  platform: Building2,
  investor: Landmark,
  franchisor: Handshake,
  network: Network,
  buying_group: ShoppingCart,
  support_service: Headphones,
  aud_practice: Stethoscope,
  ent_practice: Stethoscope,
}

export function orgTypeIcon(key: string): LucideIcon {
  return ICON_BY_KEY[key as OrgTypeKey] ?? Building2
}
