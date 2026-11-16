import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import './ui/tokens.css'
import './ui/app.css'
import './ui/editor-features.css'

const root = document.getElementById('root')
if (!root) throw new Error('#root 가 없다 — index.html 이 바뀌었는지 확인할 것')
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
