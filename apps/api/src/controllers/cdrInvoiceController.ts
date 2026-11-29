import type { Request, RequestHandler, Response } from 'express'
import { IsNull } from 'typeorm'
import {
  CDR_INVOICE_LIST_SORT_KEYS,
  CDR_LINE_ITEM_LIST_SORT_KEYS,
  type CdrInvoiceDetailResponse,
  type CdrInvoiceListResponse,
  type CdrLineItemListResponse,
} from '@quiver/types'
import { CdrEhrUser } from '../entities/CdrEhrUser'
import { CdrInvoice } from '../entities/CdrInvoice'
import { CdrAdjustment } from '../entities/CdrAdjustment'
import { CdrLineItem } from '../entities/CdrLineItem'
import { CdrPayment } from '../entities/CdrPayment'
import { CdrPatient } from '../entities/CdrPatient'
import { canPrincipalAccessPhi } from '../services/authz/withinOrg'
import { billingTransactionSignedCents } from '../services/cdr/billingTransactionSignedCents'
import { CdrSourceCapture } from '../entities/CdrSourceCapture'
import { Location } from '../entities/Location'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'
import { offsetSkip, parseOffsetListQuery } from '../util/offsetListQuery'
import type { MountCdrRoutesDeps } from '../routes/cdr'
import {
  patientSummaryRef,
  serializeInvoiceItem,
  serializeInvoiceLineItem,
} from './cdrInvoiceSerialize'

export function createCdrInvoiceController(deps: MountCdrRoutesDeps): {
  listInvoices: RequestHandler
  getInvoice: RequestHandler
  listLineItems: RequestHandler
} {
  const { dataSource } = deps

  return {
    listInvoices: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return

      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
      const patientSlug =
        typeof req.query.patientSlug === 'string' ? req.query.patientSlug.trim() : ''
      const locationSlug =
        typeof req.query.locationSlug === 'string' ? req.query.locationSlug.trim() : ''
      const staffSlug = typeof req.query.staffSlug === 'string' ? req.query.staffSlug.trim() : ''
      const paging = parseOffsetListQuery(req.query, CDR_INVOICE_LIST_SORT_KEYS, {
        sort: 'issuedAt',
        order: 'DESC',
      })
      if (!paging.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, paging.message)
        return
      }
      const { page, pageSize, order } = paging.value

      const qb = dataSource
        .getRepository(CdrInvoice)
        .createQueryBuilder('invoice')
        .innerJoinAndSelect('invoice.patient', 'patient')
        .leftJoin(Location, 'location', 'location.id = invoice.location_id')
        .leftJoin(CdrEhrUser, 'staff', 'staff.id = invoice.staff_ehr_user_id')
        .addSelect(['location.slug', 'location.name'])
        .addSelect(['staff.slug', 'staff.fullName'])
        .where('invoice.orgId = :orgId', { orgId: p.effectiveOrgId })

      if (!includeDeactivated) {
        qb.andWhere('invoice.deactivatedAt IS NULL')
      }
      if (q.length > 0) {
        qb.andWhere(
          `(patient.givenName LIKE :q OR patient.familyName LIKE :q OR patient.displayFullName LIKE :q OR patient.ehrId LIKE :q OR invoice.ehrId LIKE :q OR invoice.clinicName LIKE :q OR invoice.staffName LIKE :q)`,
          { q: `%${q}%` },
        )
      }
      if (patientSlug.length > 0) {
        qb.andWhere('patient.slug = :patientSlug', { patientSlug })
      }
      if (locationSlug.length > 0) {
        qb.andWhere('location.slug = :locationSlug', { locationSlug })
      }
      if (staffSlug.length > 0) {
        qb.andWhere('staff.slug = :staffSlug', { staffSlug })
      }

      const total = await qb.clone().getCount()
      qb.orderBy('invoice.issuedAt', order).addOrderBy('invoice.slug', order)
      const { entities: pageRows, raw: rawPage } = await qb
        .skip(offsetSkip(page, pageSize))
        .take(pageSize)
        .getRawAndEntities()

      const invoiceIds = pageRows.map((inv) => inv.id)
      const lineCounts = new Map<string, number>()
      if (invoiceIds.length > 0) {
        const counts = await dataSource
          .getRepository(CdrLineItem)
          .createQueryBuilder('line')
          .select('line.invoiceId', 'invoiceId')
          .addSelect('COUNT(*)', 'cnt')
          .where('line.orgId = :orgId', { orgId: p.effectiveOrgId })
          .andWhere('line.invoiceId IN (:...invoiceIds)', { invoiceIds })
          .andWhere('line.deactivatedAt IS NULL')
          .groupBy('line.invoiceId')
          .getRawMany<{ invoiceId: string; cnt: string }>()
        for (const row of counts) {
          lineCounts.set(row.invoiceId, parseInt(row.cnt, 10))
        }
      }

      const canPhi = canPrincipalAccessPhi(p)
      const items = pageRows.map((invoice, index) => {
        const raw = rawPage[index] as Record<string, unknown>
        const location =
          raw.location_slug != null
            ? { slug: String(raw.location_slug), name: (raw.location_name as string) ?? null }
            : null
        const staffUser =
          raw.staff_slug != null
            ? {
                slug: String(raw.staff_slug),
                fullName: (raw.staff_fullName as string) ?? null,
              }
            : null
        return {
          slug: invoice.slug,
          ehrId: invoice.ehrId,
          issuedAt: invoice.issuedAt != null ? invoice.issuedAt.toISOString() : null,
          status: invoice.status,
          totalAmountCents: invoice.totalAmountCents,
          currency: invoice.currency,
          lineItemCount: lineCounts.get(invoice.id) ?? 0,
          clinicName: invoice.clinicName,
          staffName: invoice.staffName,
          location,
          staff: staffUser,
          paymentSource: invoice.paymentSource,
          paymentSourceName: invoice.paymentSourceName,
          managedCarePlan: invoice.managedCarePlan,
          insurancePolicy: invoice.insurancePolicy,
          patient: patientSummaryRef(invoice.patient, canPhi),
        }
      })

      const payload: CdrInvoiceListResponse = {
        items,
        page,
        pageSize,
        total,
      }
      if (req.audit != null) {
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.invoice.list,
            resourceType: 'cdr_invoice',
            resourceId: 0,
            details: {
              count: items.length,
              page,
              pageSize,
              sort: paging.value.sort,
              filters: {
                q: q.length > 0,
                patientSlug: patientSlug.length > 0,
                locationSlug: locationSlug.length > 0,
                staffSlug: staffSlug.length > 0,
                includeDeactivated,
              },
            },
          },
          p,
        )
      }
      res.json(payload)
    },

    getInvoice: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return

      const slug = requireSlugParam(req, res, 'Invoice', 'format-or-missing')
      if (slug == null) return

      const invoice = await dataSource.getRepository(CdrInvoice).findOne({
        where: { slug, orgId: p.effectiveOrgId, deactivatedAt: IsNull() },
        relations: ['patient'],
      })
      if (invoice == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Invoice not found')
        return
      }

      const [location, staff, lineItems, invoiceCapture, adjustments, payments] = await Promise.all(
        [
          invoice.locationId != null
            ? dataSource.getRepository(Location).findOneBy({ id: invoice.locationId })
            : Promise.resolve(null),
          invoice.staffEhrUserId != null
            ? dataSource.getRepository(CdrEhrUser).findOneBy({ id: invoice.staffEhrUserId })
            : Promise.resolve(null),
          dataSource.getRepository(CdrLineItem).find({
            where: { orgId: p.effectiveOrgId, invoiceId: invoice.id, deactivatedAt: IsNull() },
            order: { slug: 'ASC' },
          }),
          dataSource.getRepository(CdrSourceCapture).findOneBy({ id: invoice.sourceCaptureId }),
          dataSource.getRepository(CdrAdjustment).find({
            where: { orgId: p.effectiveOrgId, invoiceId: invoice.id, deactivatedAt: IsNull() },
            order: { slug: 'ASC' },
          }),
          dataSource.getRepository(CdrPayment).find({
            where: { orgId: p.effectiveOrgId, invoiceId: invoice.id, deactivatedAt: IsNull() },
          }),
        ],
      )

      const canPhi = canPrincipalAccessPhi(p)
      let settlement = 0
      for (const pay of payments) {
        if (pay.transactionType == null || pay.amountCents == null) continue
        const n = Number(pay.amountCents)
        if (!Number.isFinite(n)) continue
        settlement += billingTransactionSignedCents(pay.transactionType, n)
      }
      const payload: CdrInvoiceDetailResponse = {
        ...serializeInvoiceItem({
          invoice,
          lineItems,
          location,
          staff,
          invoiceCapture,
          canPhi,
        }),
        patient: patientSummaryRef(invoice.patient, canPhi),
        adjustments: adjustments.map((adj) => ({
          slug: adj.slug,
          ehrId: adj.ehrId,
          adjustedAt: adj.adjustedAt != null ? adj.adjustedAt.toISOString() : null,
          amountCents: adj.amountCents,
          adjustmentType: adj.adjustmentType,
          description: canPhi ? adj.description : null,
        })),
        settlementCents: String(settlement),
        rawPayloadAccess: canPhi ? 'granted' : 'denied',
      }
      if (req.audit != null) {
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.invoice.read,
            resourceType: 'cdr_invoice',
            resourceId: Number(invoice.id),
            details: { slug: invoice.slug },
          },
          p,
        )
      }
      res.json(payload)
    },

    listLineItems: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return

      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
      const patientSlug =
        typeof req.query.patientSlug === 'string' ? req.query.patientSlug.trim() : ''
      const invoiceSlug =
        typeof req.query.invoiceSlug === 'string' ? req.query.invoiceSlug.trim() : ''
      const lineItemSlug =
        typeof req.query.lineItemSlug === 'string' ? req.query.lineItemSlug.trim() : ''
      const locationSlug =
        typeof req.query.locationSlug === 'string' ? req.query.locationSlug.trim() : ''
      const staffSlug = typeof req.query.staffSlug === 'string' ? req.query.staffSlug.trim() : ''
      const paging = parseOffsetListQuery(req.query, CDR_LINE_ITEM_LIST_SORT_KEYS, {
        sort: 'slug',
        order: 'ASC',
      })
      if (!paging.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, paging.message)
        return
      }
      const { page, pageSize, order } = paging.value

      const qb = dataSource
        .getRepository(CdrLineItem)
        .createQueryBuilder('line')
        .innerJoin(CdrInvoice, 'invoice', 'invoice.id = line.invoice_id')
        .innerJoin(CdrPatient, 'patient', 'patient.id = invoice.patient_id')
        .leftJoin(Location, 'location', 'location.id = invoice.location_id')
        .leftJoin(CdrEhrUser, 'staff', 'staff.id = invoice.staff_ehr_user_id')
        .addSelect([
          'invoice.slug',
          'invoice.ehrId',
          'invoice.issuedAt',
          'invoice.status',
          'invoice.clinicName',
          'invoice.staffName',
          'patient.slug',
          'patient.displayFullName',
          'patient.ehrId',
          'location.slug',
          'location.name',
          'staff.slug',
          'staff.fullName',
        ])
        .where('line.orgId = :orgId', { orgId: p.effectiveOrgId })

      if (!includeDeactivated) {
        qb.andWhere('line.deactivatedAt IS NULL').andWhere('invoice.deactivatedAt IS NULL')
      }
      if (q.length > 0) {
        qb.andWhere(
          `(line.description LIKE :q OR line.cptCode LIKE :q OR line.serialNumber LIKE :q OR patient.displayFullName LIKE :q OR patient.givenName LIKE :q OR patient.familyName LIKE :q OR patient.ehrId LIKE :q)`,
          { q: `%${q}%` },
        )
      }
      if (patientSlug.length > 0) {
        qb.andWhere('patient.slug = :patientSlug', { patientSlug })
      }
      if (invoiceSlug.length > 0) {
        qb.andWhere('invoice.slug = :invoiceSlug', { invoiceSlug })
      }
      if (lineItemSlug.length > 0) {
        qb.andWhere('line.slug = :lineItemSlug', { lineItemSlug })
      }
      if (locationSlug.length > 0) {
        qb.andWhere('location.slug = :locationSlug', { locationSlug })
      }
      if (staffSlug.length > 0) {
        qb.andWhere('staff.slug = :staffSlug', { staffSlug })
      }

      const total = await qb.clone().getCount()
      qb.orderBy('line.slug', order)
      const { entities: pageLines, raw: pageRaw } = await qb
        .skip(offsetSkip(page, pageSize))
        .take(pageSize)
        .getRawAndEntities()

      const items = pageLines.map((line, index) => {
        const row = pageRaw[index] as Record<string, unknown>
        const serialized = serializeInvoiceLineItem(line, canPrincipalAccessPhi(p))
        return {
          ...serialized,
          invoice: {
            slug: String(row.invoice_slug),
            ehrId: (row.invoice_ehrId as string) ?? null,
            issuedAt:
              row.invoice_issuedAt != null
                ? new Date(String(row.invoice_issuedAt)).toISOString()
                : null,
            status: (row.invoice_status as string) ?? null,
            clinicName: (row.invoice_clinicName as string) ?? null,
            staffName: (row.invoice_staffName as string) ?? null,
            location:
              row.location_slug != null
                ? {
                    slug: String(row.location_slug),
                    name: (row.location_name as string) ?? null,
                  }
                : null,
            staff:
              row.staff_slug != null
                ? {
                    slug: String(row.staff_slug),
                    fullName: (row.staff_fullName as string) ?? null,
                  }
                : null,
          },
          patient: (() => {
            const canPhi = canPrincipalAccessPhi(p)
            if (!canPhi) {
              return {
                slug: String(row.patient_slug),
                displayFullName: null,
                ehrId: null,
              }
            }
            return {
              slug: String(row.patient_slug),
              displayFullName: (row.patient_displayFullName as string) ?? null,
              ehrId: (row.patient_ehrId as string) ?? null,
            }
          })(),
        }
      })

      const payload: CdrLineItemListResponse = {
        items,
        page,
        pageSize,
        total,
      }
      if (req.audit != null) {
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.lineItem.list,
            resourceType: 'cdr_line_item',
            resourceId: 0,
            details: {
              count: items.length,
              page,
              pageSize,
              sort: paging.value.sort,
              filters: {
                q: q.length > 0,
                patientSlug: patientSlug.length > 0,
                invoiceSlug: invoiceSlug.length > 0,
                lineItemSlug: lineItemSlug.length > 0,
                locationSlug: locationSlug.length > 0,
                staffSlug: staffSlug.length > 0,
                includeDeactivated,
              },
            },
          },
          p,
        )
      }
      res.json(payload)
    },
  }
}
