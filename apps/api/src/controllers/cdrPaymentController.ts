import type { Request, RequestHandler, Response } from 'express'
import { IsNull } from 'typeorm'
import {
  CDR_PAYMENT_LIST_SORT_KEYS,
  type CdrPaymentDetailResponse,
  type CdrPaymentListResponse,
} from '@quiver/types'
import { CdrEhrUser } from '../entities/CdrEhrUser'
import { CdrInvoice } from '../entities/CdrInvoice'
import { CdrLineItem } from '../entities/CdrLineItem'
import { CdrPayment } from '../entities/CdrPayment'
import { CdrSourceCapture } from '../entities/CdrSourceCapture'
import { Location } from '../entities/Location'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { canPrincipalAccessPhi } from '../services/authz/withinOrg'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'
import { offsetSkip, parseOffsetListQuery } from '../util/offsetListQuery'
import type { MountCdrRoutesDeps } from '../routes/cdr'
import { patientSummaryRef } from './cdrInvoiceSerialize'
import { serializePaymentItem } from './cdrPaymentSerialize'

export function createCdrPaymentController(deps: MountCdrRoutesDeps): {
  listPayments: RequestHandler
  getPayment: RequestHandler
} {
  const { dataSource } = deps

  return {
    listPayments: async (req: Request, res: Response) => {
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
      const transactionType =
        typeof req.query.transactionType === 'string' ? req.query.transactionType.trim() : ''
      const paging = parseOffsetListQuery(req.query, CDR_PAYMENT_LIST_SORT_KEYS, {
        sort: 'paidAt',
        order: 'DESC',
      })
      if (!paging.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, paging.message)
        return
      }
      const { page, pageSize, order } = paging.value

      const qb = dataSource
        .getRepository(CdrPayment)
        .createQueryBuilder('payment')
        .innerJoinAndSelect('payment.patient', 'patient')
        .leftJoin(CdrInvoice, 'invoice', 'invoice.id = payment.invoice_id')
        .leftJoin(CdrLineItem, 'lineItem', 'lineItem.id = payment.line_item_id')
        .leftJoin(Location, 'location', 'location.id = payment.location_id')
        .leftJoin(CdrEhrUser, 'staff', 'staff.id = payment.staff_ehr_user_id')
        .addSelect([
          'invoice.slug',
          'invoice.ehrId',
          'invoice.issuedAt',
          'invoice.status',
          'lineItem.slug',
          'lineItem.description',
          'lineItem.typeCode',
          'lineItem.subtypeCode',
          'location.slug',
          'location.name',
          'staff.slug',
          'staff.fullName',
        ])
        .where('payment.orgId = :orgId', { orgId: p.effectiveOrgId })

      if (!includeDeactivated) {
        qb.andWhere('payment.deactivatedAt IS NULL')
      }
      if (q.length > 0) {
        qb.andWhere(
          `(patient.givenName LIKE :q OR patient.familyName LIKE :q OR patient.displayFullName LIKE :q OR patient.ehrId LIKE :q OR payment.ehrId LIKE :q OR payment.chargeId LIKE :q OR payment.clinicName LIKE :q OR payment.staffName LIKE :q OR payment.paymentMethod LIKE :q)`,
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
        qb.andWhere('lineItem.slug = :lineItemSlug', { lineItemSlug })
      }
      if (locationSlug.length > 0) {
        qb.andWhere('location.slug = :locationSlug', { locationSlug })
      }
      if (staffSlug.length > 0) {
        qb.andWhere('staff.slug = :staffSlug', { staffSlug })
      }
      if (transactionType.length > 0) {
        qb.andWhere('payment.transactionType = :transactionType', { transactionType })
      }
      const total = await qb.clone().getCount()
      qb.orderBy('payment.paidAt', order).addOrderBy('payment.slug', order)
      const { entities: pageRows, raw: rawPage } = await qb
        .skip(offsetSkip(page, pageSize))
        .take(pageSize)
        .getRawAndEntities()
      const canPhi = canPrincipalAccessPhi(p)

      const items = pageRows.map((payment, index) => {
        const raw = rawPage[index] as Record<string, unknown>
        const invoice =
          raw.invoice_slug != null
            ? ({
                slug: String(raw.invoice_slug),
                ehrId: (raw.invoice_ehrId as string) ?? null,
                issuedAt:
                  raw.invoice_issuedAt != null
                    ? new Date(String(raw.invoice_issuedAt)).toISOString()
                    : null,
                status: (raw.invoice_status as string) ?? null,
              } as CdrInvoice)
            : null
        const lineItem =
          raw.lineItem_slug != null
            ? ({
                slug: String(raw.lineItem_slug),
                description: (raw.lineItem_description as string) ?? null,
                typeCode: (raw.lineItem_typeCode as string) ?? null,
                subtypeCode: (raw.lineItem_subtypeCode as string) ?? null,
              } as CdrLineItem)
            : null
        const location =
          raw.location_slug != null
            ? ({
                slug: String(raw.location_slug),
                name: (raw.location_name as string) ?? null,
              } as Location)
            : null
        const staffUser =
          raw.staff_slug != null
            ? ({
                slug: String(raw.staff_slug),
                fullName: (raw.staff_fullName as string) ?? null,
              } as CdrEhrUser)
            : null

        return {
          ...serializePaymentItem({
            payment,
            invoice,
            lineItem,
            location,
            staff: staffUser,
            paymentCapture: null,
            canPhi,
          }),
          patient: patientSummaryRef(payment.patient, canPhi),
        }
      })

      const payload: CdrPaymentListResponse = {
        items,
        page,
        pageSize,
        total,
      }
      if (req.audit != null) {
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.payment.list,
            resourceType: 'cdr_payment',
            resourceId: 0,
            details: {
              count: items.length,
              page,
              pageSize,
              sort: paging.value.sort,
              filters: {
                q: q.length > 0,
                patientSlug: patientSlug.length > 0,
                includeDeactivated,
              },
            },
          },
          p,
        )
      }
      res.json(payload)
    },

    getPayment: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return

      const slug = requireSlugParam(req, res, 'Payment', 'format-or-missing')
      if (slug == null) return

      const payment = await dataSource.getRepository(CdrPayment).findOne({
        where: { slug, orgId: p.effectiveOrgId, deactivatedAt: IsNull() },
        relations: ['patient'],
      })
      if (payment == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Payment not found')
        return
      }

      const [invoice, lineItem, location, staff, paymentCapture] = await Promise.all([
        payment.invoiceId != null
          ? dataSource.getRepository(CdrInvoice).findOneBy({ id: payment.invoiceId })
          : Promise.resolve(null),
        payment.lineItemId != null
          ? dataSource.getRepository(CdrLineItem).findOneBy({ id: payment.lineItemId })
          : Promise.resolve(null),
        payment.locationId != null
          ? dataSource.getRepository(Location).findOneBy({ id: payment.locationId })
          : Promise.resolve(null),
        payment.staffEhrUserId != null
          ? dataSource.getRepository(CdrEhrUser).findOneBy({ id: payment.staffEhrUserId })
          : Promise.resolve(null),
        dataSource.getRepository(CdrSourceCapture).findOneBy({ id: payment.sourceCaptureId }),
      ])

      const canPhi = canPrincipalAccessPhi(p)
      const payload: CdrPaymentDetailResponse = {
        ...serializePaymentItem({
          payment,
          invoice,
          lineItem,
          location,
          staff,
          paymentCapture,
          canPhi,
        }),
        patient: patientSummaryRef(payment.patient, canPhi),
        rawPayloadAccess: canPhi ? 'granted' : 'denied',
      }
      if (req.audit != null) {
        await req.audit.log(
          {
            action: CDR_AUDIT_ACTIONS.payment.read,
            resourceType: 'cdr_payment',
            resourceId: Number(payment.id),
            details: { slug: payment.slug },
          },
          p,
        )
      }
      res.json(payload)
    },
  }
}
