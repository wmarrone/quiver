import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'

export function UsersPlaceholderRoute() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Users</CardTitle>
        <CardDescription>
          Org-scoped user administration (Plan 12) uses the X-Org-Context header.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground text-sm">
          Open an organization context to manage its users.
        </p>
      </CardContent>
    </Card>
  )
}
