// ============================================================================
// Sign-in page — verbatim port of the Rudralife sign-in design at
// https://dfoxmediadigital.com/demo/rudralife-beed-section/index.html
//
// HTML structure + class names mirror the source 1:1; the styles live in
// the sibling Login.css. The form is wired to the real /api/auth/login
// endpoint via the existing AuthContext.
// ============================================================================

import { useState, type FormEvent } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { ApiError } from '@/lib/apiClient'
import { AlertTriangle, Loader2 } from 'lucide-react'
import './Login.css'

export default function Login() {
  const { login } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!email.trim() || !password) return
    setBusy(true); setErr(null)
    try {
      await login(email.trim(), password)
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Sign in failed. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rl-login">
      <main className="signin-section">
        <div className="signin-layout">
          <div className="hero-copy">
            <h1>
              Every <span>bead.</span><br />
              Every <span>state.</span><br />
              Fully <span>traceable.</span>
            </h1>
          </div>

          <div className="form-panel">
            <section className="signin-card" aria-label="Sign in form">
              <div className="brand">
                <img className="brand-logo" src="/rudralife-logo.png" alt="Rudralife" />
                <img className="brand-divider" src="/title-after-img.png" alt="" />
              </div>

              <div className="signin-copy">
                <h2>Sign in</h2>
                <p>Enter your username &amp; password to continue.</p>
              </div>

              <form onSubmit={onSubmit}>
                <div className="form-group">
                  <label htmlFor="login-email" className="form-label">Username</label>
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    autoFocus
                    required
                    className="form-control"
                    placeholder="Enter username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="login-password" className="form-label">Password</label>
                  <input
                    id="login-password"
                    type="password"
                    autoComplete="current-password"
                    required
                    className="form-control"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>

                {err && (
                  <div className="signin-error" role="alert">
                    <AlertTriangle size={14} /> {err}
                  </div>
                )}

                <button type="submit" className="signin-btn" disabled={busy}>
                  {busy ? <><Loader2 size={14} className="animate-spin" style={{ verticalAlign: 'middle', marginRight: 6 }} />Signing in…</> : 'Sign in'}
                </button>
              </form>
            </section>
          </div>
        </div>
      </main>
    </div>
  )
}
