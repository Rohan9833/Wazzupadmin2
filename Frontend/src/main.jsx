import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import { Toaster } from 'react-hot-toast'

// Demo-only build: the Aristo/company database is not wired up on febutaz.
localStorage.setItem('dbType', 'demo')

createRoot(document.getElementById('root')).render(
  <>
    <App />
    <Toaster />
  </>
)
