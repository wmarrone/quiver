import { cn } from '@quiver/core-ui/lib/utils'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'

/**
 * Email-first sign-in, mirroring the real flow in web's AuthInitiatePage:
 * the address is collected on its own, and only then is the person offered
 * a password or a one-time code. No password field or social provider here.
 */
export function LoginForm({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div className={cn('flex flex-col gap-6', className)} {...props}>
      <Card>
        <CardHeader className="text-center">
          <CardTitle className="text-2xl">Sign in</CardTitle>
          <CardDescription>Enter your work email to continue</CardDescription>
        </CardHeader>
        <CardContent>
          <form>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="email">Email</FieldLabel>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@arrowaudiology.com"
                  required
                  className="bg-background"
                />
              </Field>
              <Field>
                <Button type="submit">Continue</Button>
                <FieldDescription className="text-center">
                  We&apos;ll check how your organization signs in, then send a code or ask for your
                  password.
                </FieldDescription>
              </Field>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
