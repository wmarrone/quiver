import aaLogoWide from '@quiver/core-ui/assets/brand/AA-Logo-Wide.svg?raw'
import { LoginForm } from './login-form'

export function LoginPage() {
  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <div className="bg-background flex flex-col gap-4 p-6 md:p-10">
        <div className="flex justify-center gap-2 md:justify-start">
          <a
            href="/"
            className="text-night flex items-center gap-2 font-medium"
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
      <div className="bg-night relative hidden overflow-hidden lg:block">
        {/* Deepened end derived from Nightfall itself rather than the retired
            Nightfall Dark, so the hero stays on-palette if --night ever moves. */}
        <div className="absolute inset-0 bg-[linear-gradient(135deg,color-mix(in_oklab,var(--night)_70%,black)_0%,var(--night)_100%)]" />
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
