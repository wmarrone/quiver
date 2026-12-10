import { In, type DataSource } from 'typeorm'
import type { ExternalCredentialHostTypeKey, FeatureKey } from '@quiver/types'
import { EXTERNAL_CREDENTIAL_HOST_TYPE_BY_CODE } from '@quiver/types'
import { Equipment } from '../../entities/Equipment'
import { Location } from '../../entities/Location'
import { OpsLicense } from '../../entities/OpsLicense'
import { Org } from '../../entities/Org'
import { Vendor } from '../../entities/Vendor'
import { VendorContract } from '../../entities/VendorContract'
import type { Principal } from '../../types/principal'
import { resolveMasterDataScopeOrgIds } from '../masterData/resolveMasterDataScope'
import { resolveReadableOpsScopeOrgIds } from '../operational/readableOpsScope'

export type ResolvedHost = {
  hostType: ExternalCredentialHostTypeKey
  hostId: number
  hostSlug: string
  hostLabel: string
  orgId: number
}

export function hostFeatureKey(hostType: ExternalCredentialHostTypeKey): FeatureKey {
  return hostType === 'equipment' ? 'operational.equipment.manage' : 'operational.facilities.manage'
}

export function hostTypeKey(code: number): ExternalCredentialHostTypeKey {
  const def = EXTERNAL_CREDENTIAL_HOST_TYPE_BY_CODE.get(code)
  if (def == null) throw new Error(`Unknown external credential host type code ${code}`)
  return def.key as ExternalCredentialHostTypeKey
}

function formatEquipmentLabel(e: Pick<Equipment, 'make' | 'model' | 'slug'>): string {
  const parts = [e.make, e.model].filter((p): p is string => p != null && p.length > 0)
  return parts.length > 0 ? parts.join(' ') : e.slug
}

function formatContractLabel(vc: Pick<VendorContract, 'description' | 'slug'>): string {
  return vc.description != null && vc.description.trim().length > 0
    ? vc.description.trim().slice(0, 120)
    : vc.slug
}

function formatLicenseLabel(lic: Pick<OpsLicense, 'issuingAuthority' | 'licenseNumber'>): string {
  return lic.issuingAuthority != null && lic.issuingAuthority.trim().length > 0
    ? `${lic.issuingAuthority} — ${lic.licenseNumber}`
    : lic.licenseNumber
}

type OpsHostTypeKey = Exclude<ExternalCredentialHostTypeKey, 'vendor'>

const OPS_HOST_RESOLVERS_BY_SLUG: Record<
  OpsHostTypeKey,
  (ds: DataSource, slug: string, scopeOrgIds: number[]) => Promise<ResolvedHost | null>
> = {
  org: async (ds, slug, scopeOrgIds) => {
    const o = await ds.getRepository(Org).findOne({ where: { slug, id: In(scopeOrgIds) } })
    return o != null && o.deactivatedAt == null
      ? { hostType: 'org', hostId: o.id, hostSlug: o.slug, hostLabel: o.name, orgId: o.id }
      : null
  },
  location: async (ds, slug, scopeOrgIds) => {
    const loc = await ds
      .getRepository(Location)
      .findOne({ where: { slug, orgId: In(scopeOrgIds) } })
    return loc != null && loc.deactivatedAt == null
      ? {
          hostType: 'location',
          hostId: loc.id,
          hostSlug: loc.slug,
          hostLabel: loc.name,
          orgId: loc.orgId,
        }
      : null
  },
  equipment: async (ds, slug, scopeOrgIds) => {
    const e = await ds.getRepository(Equipment).findOne({ where: { slug, orgId: In(scopeOrgIds) } })
    return e != null && e.deactivatedAt == null
      ? {
          hostType: 'equipment',
          hostId: e.id,
          hostSlug: e.slug,
          hostLabel: formatEquipmentLabel(e),
          orgId: e.orgId,
        }
      : null
  },
  vendor_contract: async (ds, slug, scopeOrgIds) => {
    const vc = await ds
      .getRepository(VendorContract)
      .findOne({ where: { slug, orgId: In(scopeOrgIds) } })
    return vc != null && vc.deactivatedAt == null
      ? {
          hostType: 'vendor_contract',
          hostId: vc.id,
          hostSlug: vc.slug,
          hostLabel: formatContractLabel(vc),
          orgId: vc.orgId,
        }
      : null
  },
  ops_license: async (ds, slug, scopeOrgIds) => {
    const lic = await ds
      .getRepository(OpsLicense)
      .findOne({ where: { slug, orgId: In(scopeOrgIds) } })
    return lic != null && lic.deactivatedAt == null
      ? {
          hostType: 'ops_license',
          hostId: lic.id,
          hostSlug: lic.slug,
          hostLabel: formatLicenseLabel(lic),
          orgId: lic.orgId,
        }
      : null
  },
}

const HOST_RESOLVERS_BY_ID: Record<
  ExternalCredentialHostTypeKey,
  (ds: DataSource, id: number, orgId: number) => Promise<ResolvedHost | null>
> = {
  org: async (ds, id, orgId) => {
    const o = await ds.getRepository(Org).findOne({ where: { id } })
    return o != null && o.id === orgId
      ? { hostType: 'org', hostId: o.id, hostSlug: o.slug, hostLabel: o.name, orgId: o.id }
      : null
  },
  location: async (ds, id, orgId) => {
    const loc = await ds.getRepository(Location).findOne({ where: { id, orgId } })
    return loc != null
      ? {
          hostType: 'location',
          hostId: loc.id,
          hostSlug: loc.slug,
          hostLabel: loc.name,
          orgId: loc.orgId,
        }
      : null
  },
  equipment: async (ds, id, orgId) => {
    const e = await ds.getRepository(Equipment).findOne({ where: { id, orgId } })
    return e != null
      ? {
          hostType: 'equipment',
          hostId: e.id,
          hostSlug: e.slug,
          hostLabel: formatEquipmentLabel(e),
          orgId: e.orgId,
        }
      : null
  },
  vendor_contract: async (ds, id, orgId) => {
    const vc = await ds.getRepository(VendorContract).findOne({ where: { id, orgId } })
    return vc != null
      ? {
          hostType: 'vendor_contract',
          hostId: vc.id,
          hostSlug: vc.slug,
          hostLabel: formatContractLabel(vc),
          orgId: vc.orgId,
        }
      : null
  },
  ops_license: async (ds, id, orgId) => {
    const lic = await ds.getRepository(OpsLicense).findOne({ where: { id, orgId } })
    return lic != null
      ? {
          hostType: 'ops_license',
          hostId: lic.id,
          hostSlug: lic.slug,
          hostLabel: formatLicenseLabel(lic),
          orgId: lic.orgId,
        }
      : null
  },
  vendor: async (ds, id, orgId) => {
    const v = await ds.getRepository(Vendor).findOne({ where: { id, orgId } })
    return v != null
      ? { hostType: 'vendor', hostId: v.id, hostSlug: v.slug, hostLabel: v.name, orgId: v.orgId }
      : null
  },
}

export async function resolveHost(
  dataSource: DataSource,
  hostType: ExternalCredentialHostTypeKey,
  hostSlug: string,
  principal: Principal,
): Promise<ResolvedHost | null> {
  if (hostType === 'vendor') {
    const scopeOrgIds = await resolveMasterDataScopeOrgIds(dataSource, principal.effectiveOrgId)
    const v = await dataSource.getRepository(Vendor).findOne({
      where: { slug: hostSlug, orgId: In(scopeOrgIds) },
    })
    return v != null && v.deactivatedAt == null
      ? { hostType, hostId: v.id, hostSlug: v.slug, hostLabel: v.name, orgId: v.orgId }
      : null
  }
  const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, principal, {
    featureKeys: [hostFeatureKey(hostType)],
  })
  if (scopeOrgIds.length === 0) return null
  return OPS_HOST_RESOLVERS_BY_SLUG[hostType](dataSource, hostSlug, scopeOrgIds)
}

export async function resolveHostById(
  dataSource: DataSource,
  hostType: ExternalCredentialHostTypeKey,
  hostId: number,
  orgId: number,
): Promise<ResolvedHost | null> {
  return HOST_RESOLVERS_BY_ID[hostType](dataSource, hostId, orgId)
}
