/** Shared offset list envelope for server-paged Clinical Review tables. */
export const NOAH_DELETED_LIST_DEFAULT_PAGE_SIZE = 50
export const NOAH_DELETED_LIST_MAX_PAGE_SIZE = 200
/** `page * pageSize` above this is rejected. Each branch would otherwise scan that deep. */
export const NOAH_DELETED_LIST_MAX_WINDOW = 10_000

export const CDR_LIST_DEFAULT_PAGE_SIZE = 25
export const CDR_LIST_MAX_PAGE_SIZE = 100
/** Client-side floor before sending `q` — leading-wildcard LIKE cannot use an index. */
export const CDR_LIST_MIN_SEARCH_LENGTH = 2

export type OffsetPageMeta = {
  page: number
  pageSize: number
  total: number
}

export type OffsetPageResponse<T> = {
  items: readonly T[]
} & OffsetPageMeta

export const CDR_PATIENT_LIST_SORT_KEYS = ['familyName', 'ehrId'] as const
export type CdrPatientListSortKey = (typeof CDR_PATIENT_LIST_SORT_KEYS)[number]

export const CDR_INVOICE_LIST_SORT_KEYS = ['issuedAt'] as const
export type CdrInvoiceListSortKey = (typeof CDR_INVOICE_LIST_SORT_KEYS)[number]

export const CDR_PAYMENT_LIST_SORT_KEYS = ['paidAt'] as const
export type CdrPaymentListSortKey = (typeof CDR_PAYMENT_LIST_SORT_KEYS)[number]

export const CDR_LINE_ITEM_LIST_SORT_KEYS = ['slug'] as const
export type CdrLineItemListSortKey = (typeof CDR_LINE_ITEM_LIST_SORT_KEYS)[number]

export const CDR_VISIT_LIST_SORT_KEYS = ['scheduledAt'] as const
export type CdrVisitListSortKey = (typeof CDR_VISIT_LIST_SORT_KEYS)[number]

export const CDR_DEVICE_LIST_SORT_KEYS = ['observedAt'] as const
export type CdrDeviceListSortKey = (typeof CDR_DEVICE_LIST_SORT_KEYS)[number]

export type ListSortOrder = 'ASC' | 'DESC'
