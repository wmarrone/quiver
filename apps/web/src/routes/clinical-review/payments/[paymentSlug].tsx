import { PaymentDetailView } from '@/components/clinicalReview/PaymentDetailView'
import { useParams } from 'react-router-dom'

export default function ClinicalReviewPaymentDetailRoute() {
  const { paymentSlug } = useParams<{ paymentSlug: string }>()
  if (paymentSlug == null) return null
  return <PaymentDetailView paymentSlug={paymentSlug} />
}
