import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'

const root = createRoot(document.getElementById('root')!)

if (window.location.pathname === '/present') {
  // The presenter wall is a separate surface from guest intake (ADR-0020). The guest `App`, the
  // router, and the guest API client are never loaded on this path.
  const PresenterWall = lazy(() => import('./PresenterWall'))
  root.render(
    <StrictMode>
      <Suspense fallback={null}>
        <PresenterWall />
      </Suspense>
    </StrictMode>,
  )
} else {
  void import('./App').then(({ default: App }) => {
    root.render(
      <StrictMode>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </StrictMode>,
    )
  })
}
