import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import GlassCursor from './components/GlassCursor'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <>
      <App />
      <GlassCursor />
    </>
  </StrictMode>,
)
