import { PaymentList } from '@/components/clinicalReview/PaymentList'
import { useParams } from 'react-router-dom'

export default function AdminClinicalReviewPaymentsRoute() {
  const { slug } = useParams<{ slug: string }>()
  const basePath =
    slug != null ? `/admin/orgs/${encodeURIComponent(slug)}/clinical-review` : '/clinical-review'
  return <PaymentList basePath={basePath} contextLabel="Platform admin view" />
}
