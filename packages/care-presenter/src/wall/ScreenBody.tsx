import { Component, type ReactNode } from 'react'
import type { PresentableScreen, ScreenViewModel } from '../contract'

/** C7: anything that is not Ready shows the screen's own plain "not ready" state. */
export function ScreenBody({
  screen,
  viewModel,
}: {
  screen: PresentableScreen
  viewModel: ScreenViewModel
}) {
  const Body = viewModel.readiness === 'ready' ? screen.Render : screen.NotReady
  return <Body viewModel={viewModel} />
}

/** A screen that throws fails to neutral (BR-4, AC-77) instead of leaving a broken wall. */
export class ScreenErrorBoundary extends Component<
  { onError: () => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  componentDidCatch(): void {
    this.props.onError()
  }

  render(): ReactNode {
    return this.state.failed ? null : this.props.children
  }
}
