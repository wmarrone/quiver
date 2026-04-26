import { LocationList } from '@/components/locations/LocationList'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Link, useParams } from 'react-router-dom'

export default function PlatformOrgLocationsRoute() {
  const { slug: slugParam } = useParams()
  const slug = slugParam != null ? decodeURIComponent(slugParam) : ''

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <Button type="button" variant="ghost" size="sm" className="-ml-2" asChild>
        <Link to={`/admin/orgs/${encodeURIComponent(slug)}`}>← Organization</Link>
      </Button>
      <LocationList contextLabel={slug} />
    </div>
  )
}
