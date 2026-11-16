import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import './ui/tokens.css'
import './ui/app.css'
import './ui/editor-features.css'

const root = document.getElementById('root')
if (!root) throw new Error('#root가 없습니다. index.html을 확인하세요.')
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
