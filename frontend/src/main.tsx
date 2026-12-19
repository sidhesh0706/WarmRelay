import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import './dispatch.css'

const Screen = new URLSearchParams(location.search).has('lab')
  ? lazy(() => import('./scenario-lab/ScenarioLab').then(module => ({ default: module.ScenarioLab })))
  : lazy(() => import('./App').then(module => ({ default: module.App })))

createRoot(document.getElementById('root')!).render(
  <StrictMode><Suspense fallback={<main className="signout-progress"><h1 role="status">Loading WarmRelay…</h1></main>}><Screen /></Suspense></StrictMode>,
)
