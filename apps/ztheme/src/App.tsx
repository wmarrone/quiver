import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AppShell } from '@quiver/core-ui/layouts'
import type { AppShellConfig } from '@quiver/core-ui/layouts'
import { DashboardPage } from './pages/dashboard/DashboardPage'
import { LoginPage } from './pages/login/LoginPage'
import { ChartsPage } from './pages/charts/ChartsPage'
import { ColorsPage } from './pages/colors/ColorsPage'
import { ComponentsPage } from './pages/components/ComponentsPage'
import { useTheme } from './hooks/use-theme'
import aaLogoWide from '@quiver/core-ui/assets/brand/aa-outlines-wide.svg?raw'
import {
  BarChart2Icon,
  LayoutDashboardIcon,
  PaletteIcon,
  ComponentIcon,
  FolderIcon,
  GalleryVerticalEndIcon,
  AudioWaveformIcon,
  CommandIcon,
  LogInIcon,
} from 'lucide-react'

const navConfig: AppShellConfig = {
  teams: [
    {
      name: 'Quiver',
      logo: <GalleryVerticalEndIcon />,
      plan: 'ztheme',
    },
    {
      name: 'Arrow Audiology',
      logo: <AudioWaveformIcon />,
      plan: 'Production',
    },
    {
      name: 'Dev',
      logo: <CommandIcon />,
      plan: 'Development',
    },
  ],
  navMain: [
    {
      title: 'Dashboard',
      url: '/',
      icon: <LayoutDashboardIcon />,
      items: [],
    },
    {
      title: 'Components',
      url: '/components',
      icon: <ComponentIcon />,
      items: [
        { title: 'Buttons & Groups', url: '/components#buttons' },
        { title: 'Badges', url: '/components#badges' },
        { title: 'Cards', url: '/components#cards' },
        { title: 'Alerts', url: '/components#alerts' },
        { title: 'Inputs', url: '/components#inputs' },
        { title: 'Selection', url: '/components#selection' },
        { title: 'Overlays', url: '/components#overlays' },
        { title: 'Navigation', url: '/components#navigation' },
        { title: 'Data Display', url: '/components#data-display' },
        { title: 'Feedback', url: '/components#feedback' },
      ],
    },
    {
      title: 'Colors',
      url: '/colors',
      icon: <PaletteIcon />,
      items: [
        { title: 'Semantic Tokens', url: '/colors#semantic' },
        { title: 'Chart Colors', url: '/colors#chart' },
        { title: 'Tailwind palette', url: '/colors#tailwind' },
      ],
    },
    {
      title: 'Charts',
      url: '/charts',
      icon: <BarChart2Icon />,
      items: [
        { title: 'Area Charts', url: '/charts#area' },
        { title: 'Bar Charts', url: '/charts#bar' },
        { title: 'Line Charts', url: '/charts#line' },
        { title: 'Pie Charts', url: '/charts#pie' },
        { title: 'Radar Charts', url: '/charts#radar' },
        { title: 'Radial Charts', url: '/charts#radial' },
        { title: 'Color Families', url: '/charts#families' },
      ],
    },
    {
      title: 'Login Page',
      url: '/login',
      icon: <LogInIcon />,
      items: [],
    },
  ],
  navProjects: [
    {
      name: 'API',
      url: '#',
      icon: <FolderIcon />,
    },
    {
      name: 'Web App',
      url: '#',
      icon: <FolderIcon />,
    },
  ],
  user: {
    name: 'Dev User',
    email: 'dev@example.com',
    avatar: '',
  },
}

export default function App() {
  const { theme, toggleTheme } = useTheme()

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          element={
            <AppShell
              config={navConfig}
              title={
                <span
                  role="img"
                  aria-label="Arrow Audiology"
                  className="inline-block text-[#02262C] dark:text-cyan-400 [&>svg]:h-9 [&>svg]:w-auto sm:[&>svg]:h-11"
                  dangerouslySetInnerHTML={{ __html: aaLogoWide }}
                />
              }
              theme={theme}
              onThemeToggle={toggleTheme}
            />
          }
        >
          <Route index element={<DashboardPage />} />
          <Route path="components" element={<ComponentsPage />} />
          <Route path="colors" element={<ColorsPage />} />
          <Route path="charts" element={<ChartsPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
