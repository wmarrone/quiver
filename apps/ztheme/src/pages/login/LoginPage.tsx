import aaLogoWide from '@quiver/core-ui/assets/brand/aa-logo-wide.svg?raw'
import { LoginForm } from './login-form'

export function LoginPage() {
  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <div className="bg-background flex flex-col gap-4 p-6 md:p-10">
        <div className="flex justify-center gap-2 md:justify-start">
          <a
            href="/"
            className="text-night-dark flex items-center gap-2 font-medium"
            aria-label="Arrow Audiology"
          >
            <span
              role="img"
              aria-hidden
              className="inline-block [&>svg]:h-8 [&>svg]:w-auto"
              dangerouslySetInnerHTML={{ __html: aaLogoWide }}
            />
          </a>
        </div>
        <div className="flex flex-1 items-center justify-center">
          <div className="w-full max-w-sm">
            <LoginForm />
          </div>
        </div>
      </div>
      <div className="bg-night-dark relative hidden overflow-hidden lg:block">
        <div className="absolute inset-0 bg-[linear-gradient(135deg,oklch(0.236_0.02_267.8)_0%,oklch(0.333_0.046_263.7)_100%)]" />
        <div className="relative flex h-full flex-col justify-center px-12 text-white">
          <p className="text-gold text-caption mb-3">Arrow Audiology Platform</p>
          <h1 className="text-display mb-4 max-w-md text-white">
            Transforming how hearing healthcare is delivered
          </h1>
          <p className="text-night-mist max-w-sm text-base leading-relaxed">
            One platform behind a family of brands — pioneering measurably better clinical outcomes.
          </p>
        </div>
      </div>
    </div>
  )
}
