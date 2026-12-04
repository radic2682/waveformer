import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { installContextBlocker } from './app/contextBlock'
import './ui/tokens.css'
import './ui/app.css'
import './ui/editor-features.css'
import './ui/editor-interact.css'
import './ui/shell.css'
import './ui/edit-tools.css'
import './ui/export.css'
import './ui/context-menu.css'
import './ui/groups-annotations.css'
import './ui/mcp.css'
import './ui/overview.css'
import './ui/toolbar.css'
import './ui/markup.css'
import './ui/zoomout.css'
import './ui/settings.css'

installContextBlocker()
const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element. Check index.html.')
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
