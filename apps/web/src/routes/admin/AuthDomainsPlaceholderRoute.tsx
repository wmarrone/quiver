import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'

export function AuthDomainsPlaceholderRoute() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Auth domains</CardTitle>
        <CardDescription>Managed in the Auth Domain admin experience (Plan 11).</CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground text-sm">
          This screen will list and reconcile auth domains.
        </p>
      </CardContent>
    </Card>
  )
}
