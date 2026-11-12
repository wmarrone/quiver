import type { DataSource } from 'typeorm'
import { CrossOrgAccessResolver } from './CrossOrgAccessResolver'
import type { CrossOrgAccessLevel } from './CrossOrgAccessResolver'
import {
  mergeFinancialEntry,
  VcpOrgRollupService,
  type AuthorizedFinancialTree,
  type FinancialTreeNode,
} from '../vcp/vcpOrgRollupService'

/**
 * Grant and financial-tree admission for one org.
 * `stakeholderReadOnly` follows the stakeholder rule on its own: true when the
 * financial node is stakeholder-only, or when the only grant path is stakeholder.
 * The tree wins when both exist. A financial node that omits the flag is read-only.
 */
export type MergedOrgAdmission = {
  accessLevel: CrossOrgAccessLevel
  canAccessPhi: boolean
  stakeholderReadOnly: boolean
}

export type ResolveMergedOrgAdmissionArgs = {
  sourceOrgId: number
  targetOrgId: number
  isAdmin: boolean
  isPlatformAdmin: boolean
  /**
   * Home or perspective tree already loaded for `sourceOrgId`.
   * The helper does not load another. Ignored when `financialNode` is set.
   */
  tree?: AuthorizedFinancialTree
  /**
   * Financial side of the merge, already chosen by the caller.
   * `null` means the target is not in that slice. The helper does not walk.
   */
  financialNode?: FinancialTreeNode | null
}

export type ResolvedMergedOrgAdmission = {
  admission: MergedOrgAdmission | null
  /** Tree used for the lookup. Null when the caller passed `financialNode`. */
  tree: AuthorizedFinancialTree | null
}

/**
 * Uncapped grant merged with one financial-tree node.
 * Does not send HTTP. A conflicting placement throws from the tree load
 * and must not be caught here.
 */
export async function resolveMergedOrgAdmission(
  dataSource: DataSource,
  args: ResolveMergedOrgAdmissionArgs,
): Promise<ResolvedMergedOrgAdmission> {
  const grants = await new CrossOrgAccessResolver(dataSource).resolveAccess(
    args.sourceOrgId,
    args.targetOrgId,
    { isAdmin: args.isAdmin, isPlatformAdmin: args.isPlatformAdmin },
  )
  let tree: AuthorizedFinancialTree | null = null
  let financial: FinancialTreeNode | null
  if (args.financialNode !== undefined) {
    financial = args.financialNode
  } else if (args.tree != null) {
    tree = args.tree
    financial = args.tree.nodesByOrgId.get(args.targetOrgId) ?? null
  } else {
    tree = await new VcpOrgRollupService(dataSource).authorizedFinancialTree(args.sourceOrgId, {
      isAdmin: args.isAdmin,
    })
    financial = tree.nodesByOrgId.get(args.targetOrgId) ?? null
  }
  const grant = grants[0] ?? null
  const merged = mergeFinancialEntry(grant, financial)
  if (merged == null) {
    return { admission: null, tree }
  }
  return {
    admission: {
      accessLevel: merged.accessLevel,
      canAccessPhi: merged.canAccessPhi,
      stakeholderReadOnly: stakeholderReadOnly(grant, financial),
    },
    tree,
  }
}

/**
 * Tree wins. A grant-only stakeholder path is read-only.
 * Both sides record the flag from the same path fact as `canAccessPhi`.
 * The write rule reads the flag and does not read `canAccessPhi`.
 * A present node or grant that omits the flag is read-only. A missing grant
 * is not a stakeholder path.
 */
export function stakeholderReadOnly(
  grant: { stakeholderOnly: boolean } | null,
  financial: { stakeholderOnly: boolean } | null,
): boolean {
  if (financial != null) return financial.stakeholderOnly !== false
  return grant != null && grant.stakeholderOnly !== false
}

/** True when this admission must not create or update operational records. */
export function operationalAdmissionDeniesWrite(
  admission: MergedOrgAdmission | null,
  supportServiceCaller: boolean,
): boolean {
  if (admission == null) return true
  if (admission.stakeholderReadOnly) return true
  if (!supportServiceCaller && admission.accessLevel !== 'full') return true
  return false
}
