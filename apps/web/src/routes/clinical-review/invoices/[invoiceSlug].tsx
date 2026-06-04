import { InvoiceDetailView } from '@/components/clinicalReview/InvoiceDetailView'
import { useParams } from 'react-router-dom'

export default function ClinicalReviewInvoiceDetailRoute() {
  const { invoiceSlug: slugParam } = useParams()
  const invoiceSlug = slugParam != null ? decodeURIComponent(slugParam) : undefined
  if (invoiceSlug == null) return null
  return <InvoiceDetailView invoiceSlug={invoiceSlug} />
}
