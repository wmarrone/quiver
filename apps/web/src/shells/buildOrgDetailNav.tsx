import { canAccessFeature } from '@/lib/featureAccess'
import type { NavGroup, NavMainItem } from '@quiver/core-ui/layouts'
import type { FeatureAccessResponse } from '@quiver/types'
import { ORG_TYPE_BY_CODE, truncateOrgNameWithEhrBinding } from '@quiver/types'
import {
  Calendar,
  CircleDollarSign,
  ClipboardList,
  Clock,
  Database,
  Files,
  FileUp,
  Fingerprint,
  GitBranch,
  Layers,
  Link2,
  LayoutDashboard,
  List,
  MapPin,
  Network,
  Archive,
  RefreshCw,
  Stethoscope,
  Tags,
  Target,
  Users,
} from 'lucide-react'

export type BuildOrgDetailNavOptions = {
  orgSlug: string
  orgName: string
  orgType: number | undefined
  ehrSystem?: number | null
  ehrPracticeId?: string | null
  /** Practice-group Network (`is_practice_group`); units live on this org. */
  isPracticeGroup?: boolean
  features: string[]
  /** DB-backed `platform.patient_intake_view_enabled` flag from `/api/me`. */
  patientIntakeViewEnabled?: boolean
}

function isPracticeOrg(orgType: number | undefined): boolean {
  const key = orgType != null ? ORG_TYPE_BY_CODE.get(orgType)?.key : undefined
  return key === 'aud_practice' || key === 'ent_practice'
}

function basePath(orgSlug: string): string {
  return `/admin/orgs/${encodeURIComponent(orgSlug)}`
}

/** True when org-detail already has a VCP Plans item (practice orgs only today). */
export function orgDetailNavHasVcpPlans(groups: NavGroup[]): boolean {
  return groups.some((g) =>
    g.items.some(
      (i) =>
        i.url.endsWith('/vcp/plans') ||
        (i.items?.some((s) => s.url.endsWith('/vcp/plans')) ?? false),
    ),
  )
}

/**
 * Org-scoped nav groups prepended above the global operator nav while a
 * platform operator is inside `/admin/orgs/:slug`.
 */
export function buildOrgDetailNav(opts: BuildOrgDetailNavOptions): NavGroup[] {
  const {
    orgSlug,
    orgName,
    orgType,
    ehrSystem,
    ehrPracticeId,
    isPracticeGroup = false,
    features,
    patientIntakeViewEnabled = false,
  } = opts
  const base = basePath(orgSlug)
  const practice = isPracticeOrg(orgType)
  const ac: FeatureAccessResponse = { features }
  const navOrgName = orgName.trim().length > 0 ? orgName : 'Organization'

  const overviewGroup: NavGroup = {
    label: truncateOrgNameWithEhrBinding({ name: navOrgName, ehrSystem, ehrPracticeId }, 28),
    surface: 'org-context',
    items: [
      {
        title: 'Overview',
        url: base,
        icon: <LayoutDashboard className="size-4" />,
        matchEnd: true,
      },
      {
        title: 'Relationships',
        url: `${base}/relationships`,
        icon: <Network className="size-4" />,
      },
      {
        title: 'Network',
        url: `${base}/network`,
        icon: <GitBranch className="size-4" />,
      },
      {
        title: 'Auth domains',
        url: `${base}/auth-domains`,
        icon: <Fingerprint className="size-4" />,
      },
    ],
  }

  const adminItems: NavMainItem[] = [
    {
      title: 'Users',
      url: `${base}/users`,
      icon: <Users className="size-4" />,
    },
  ]
  if (practice) {
    adminItems.push(
      {
        title: 'Locations',
        url: `${base}/locations`,
        icon: <MapPin className="size-4" />,
      },
      {
        title: 'Operating units',
        url: `${base}/operating-units`,
        icon: <Layers className="size-4" />,
      },
      {
        title: 'Location tags',
        url: `${base}/location-tags`,
        icon: <Tags className="size-4" />,
      },
      {
        title: 'Appointment types',
        url: `${base}/appointment-types`,
        icon: <Calendar className="size-4" />,
      },
      {
        title: 'TPA fee mappings',
        url: `${base}/fee-mappings`,
        icon: <CircleDollarSign className="size-4" />,
      },
      {
        title: 'Adjustment types',
        url: `${base}/adjustment-type-mappings`,
        icon: <CircleDollarSign className="size-4" />,
      },
      {
        title: 'Reporting hours',
        url: `${base}/reporting-hours`,
        icon: <Clock className="size-4" />,
      },
    )
  } else if (isPracticeGroup) {
    adminItems.push({
      title: 'Operating units',
      url: `${base}/operating-units`,
      icon: <Layers className="size-4" />,
    })
  }

  const groups: NavGroup[] = [
    overviewGroup,
    { label: 'Administration', surface: 'org-context', items: adminItems },
  ]

  if (practice) {
    const clinicalItems: NavMainItem[] = [
      {
        title: 'EHR connection',
        url: `${base}/ehr`,
        icon: <Database className="size-4" />,
      },
    ]
    clinicalItems.push(
      {
        title: 'NOAH ES',
        url: `${base}/noah-es`,
        icon: <Link2 className="size-4" />,
      },
      {
        title: 'File pipeline',
        url: `${base}/file-pipeline`,
        icon: <Files className="size-4" />,
      },
      {
        title: 'Data imports',
        url: `${base}/data-imports`,
        icon: <FileUp className="size-4" />,
      },
      {
        title: 'EHR lists',
        url: `${base}/ehr-lists`,
        icon: <List className="size-4" />,
      },
      {
        title: 'Intake assignment',
        url: `${base}/intake-assignment`,
        icon: <ClipboardList className="size-4" />,
      },
      {
        title: 'Clinical review',
        url: `${base}/clinical-review`,
        icon: <Stethoscope className="size-4" />,
      },
    )
    if (patientIntakeViewEnabled && canAccessFeature(ac, 'cdr.clinical-review.read')) {
      clinicalItems.push({
        title: 'Unmatched intake',
        url: `${base}/clinical-review/unmatched-intake`,
        icon: <ClipboardList className="size-4" />,
      })
    }
    if (canAccessFeature(ac, 'cdr.noah-deleted.read')) {
      clinicalItems.push({
        title: 'Deleted in Noah',
        url: `${base}/clinical-review/deleted-in-noah`,
        icon: <Archive className="size-4" />,
      })
    }
    clinicalItems.push({
      title: 'Patient cohort cache',
      url: `${base}/cohort-cache`,
      icon: <RefreshCw className="size-4" />,
    })
    if (canAccessFeature(ac, 'bullseye.viewer')) {
      clinicalItems.push({
        title: 'Bullseye Viewer',
        url: `${base}/bullseye`,
        icon: <Target className="size-4" />,
      })
    }
    groups.push({ label: 'Clinical data', surface: 'org-context', items: clinicalItems })

    const analyticsItems: NavMainItem[] = []
    if (canAccessFeature(ac, 'vcp.planner') || canAccessFeature(ac, 'vcp.calculator')) {
      analyticsItems.push({
        title: 'VCP Plans',
        url: `${base}/vcp/plans`,
        icon: <ClipboardList className="size-4" />,
      })
    }
    if (
      canAccessFeature(ac, 'vcp.planner') ||
      canAccessFeature(ac, 'vcp.calculator') ||
      canAccessFeature(ac, 'financial.dashboard.practice') ||
      canAccessFeature(ac, 'financial.dashboard.portfolio')
    ) {
      analyticsItems.push({
        title: 'KPI history',
        url: `${base}/kpi-history`,
        icon: <ClipboardList className="size-4" />,
      })
    }
    if (analyticsItems.length > 0) {
      groups.push({ label: 'Analytics', surface: 'org-context', items: analyticsItems })
    }
  }

  return groups
}
