import type { PresentableScreen } from '@quiver/care-presenter'
import { ScreenBody, WALL_BODY_PX } from '@quiver/care-presenter'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import type { CarePresenterReadiness } from '@quiver/types'

const PREVIEW_SCALE = 0.22

/** The screen as the patient will see it, scaled down. Provider-only; never sent anywhere. */
function ScreenPreview({ screen }: { screen: PresentableScreen }) {
  return (
    <div
      aria-hidden
      className="relative shrink-0 overflow-hidden rounded border"
      style={{ width: 1280 * PREVIEW_SCALE, height: 720 * PREVIEW_SCALE }}
    >
      <div
        style={{
          width: 1280,
          height: 720,
          transform: `scale(${PREVIEW_SCALE})`,
          transformOrigin: 'top left',
          background: '#0b2545',
          color: '#ffffff',
          fontSize: WALL_BODY_PX,
          padding: '32px 64px',
          boxSizing: 'border-box',
          pointerEvents: 'none',
        }}
      >
        <ScreenBody screen={screen} viewModel={screen.previewViewModel} />
      </div>
    </div>
  )
}

export function PresenterScreenList(props: {
  screens: readonly PresentableScreen[]
  readinessOf: (screen: PresentableScreen) => CarePresenterReadiness
  applies: (screen: PresentableScreen) => boolean
  liveKey: string | null
  phaseLive: boolean
  canShow: boolean
  onShow: (screen: PresentableScreen) => void
}) {
  const { screens, readinessOf, applies, liveKey, phaseLive, canShow, onShow } = props
  return (
    <Card>
      <CardHeader>
        <CardTitle>Screens</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col gap-3">
          {screens.map((screen) => {
            const readiness = readinessOf(screen)
            const isLive = liveKey === screen.key && phaseLive
            return (
              <li
                key={screen.key}
                className="flex flex-wrap items-center gap-4 rounded-md border p-3"
                data-testid={`screen-${screen.key}`}
              >
                <ScreenPreview screen={screen} />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{screen.name}</span>
                    {screen.isTestScreen ? <Badge variant="outline">Test</Badge> : null}
                    {readiness === 'ready' ? (
                      <Badge variant="success">Ready</Badge>
                    ) : readiness === 'not_applicable' ? (
                      <Badge variant="outline">Not applicable</Badge>
                    ) : (
                      <Badge variant="warning">Not ready</Badge>
                    )}
                    {!applies(screen) ? (
                      <Badge variant="warning">Not for this visit type</Badge>
                    ) : null}
                    {isLive ? <Badge>On the display</Badge> : null}
                  </div>
                  <p className="text-muted-foreground text-sm">{screen.description}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={isLive ? 'secondary' : 'default'}
                  disabled={!canShow}
                  onClick={() => onShow(screen)}
                >
                  {isLive ? 'Showing' : 'Show on display'}
                </Button>
              </li>
            )
          })}
        </ul>
      </CardContent>
    </Card>
  )
}
