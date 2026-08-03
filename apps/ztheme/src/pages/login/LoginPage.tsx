import { AuthShell } from '@quiver/core-ui/layouts'
import { LoginForm } from './login-form'

export function LoginPage() {
  return (
    <AuthShell tagline>
      <LoginForm />
    </AuthShell>
  )
}
