import { PaymentDetailView } from '@/components/clinicalReview/PaymentDetailView'
import { useParams } from 'react-router-dom'

export default function AdminClinicalReviewPaymentDetailRoute() {
  const { slug, paymentSlug } = useParams<{ slug: string; paymentSlug: string }>()
  if (paymentSlug == null) return null
  const basePath =
    slug != null ? `/admin/orgs/${encodeURIComponent(slug)}/clinical-review` : '/clinical-review'
  return <PaymentDetailView paymentSlug={paymentSlug} basePath={basePath} />
}
