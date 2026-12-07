import { forgotPassword } from './actions'
import Link from 'next/link'
import NavbarServer from '@/components/NavbarServer'

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ message?: string, success?: string }> }) {
  const resolvedParams = await searchParams;

  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: "100vh" }}>
      <NavbarServer />
      <main id="main-content" style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: "2rem 1rem" }}>
        <div className="wsc-card" style={{ padding: "2.5rem", width: "100%", maxWidth: "420px", boxShadow: "var(--shadow-md)" }}>
          <h1 style={{ textAlign: "center", fontSize: "2rem", marginBottom: "0.5rem" }}>Reset Password</h1>
          <p style={{ textAlign: "center", color: "var(--ink-3)", marginBottom: "1.75rem", fontSize: "0.95rem" }}>Enter your email to receive a reset link</p>

          {resolvedParams.message && (
            <p role="alert" style={{ color: "oklch(0.45 0.18 25)", background: "oklch(0.95 0.04 25)", padding: "0.75rem 1rem", borderRadius: "var(--r-md)", marginBottom: "1rem", textAlign: "center", fontSize: "0.9rem" }}>
              {resolvedParams.message}
            </p>
          )}
          {resolvedParams.success && (
            <p role="status" style={{ color: "oklch(0.36 0.11 160)", background: "var(--sage-soft)", padding: "1rem", borderRadius: "var(--r-md)", marginBottom: "1rem", textAlign: "center", fontSize: "0.9rem" }}>
              {resolvedParams.success}
            </p>
          )}

          {!resolvedParams.success && (
            <form action={forgotPassword} style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              <div>
                <label htmlFor="email" className="wsc-label">Email</label>
                <input id="email" name="email" type="email" autoComplete="email" spellCheck={false} required className="wsc-input" placeholder="you@example.com" />
              </div>
              <button type="submit" className="wsc-btn wsc-btn-primary" style={{ marginTop: "0.5rem", width: "100%" }}>Send Reset Link</button>
            </form>
          )}

          <div style={{ textAlign: "center", marginTop: "1.5rem" }}>
            <Link href="/login" style={{ color: "var(--clay)", fontWeight: 600, fontSize: "0.9rem", textDecoration: "underline", textUnderlineOffset: 3 }}>Back to Login</Link>
          </div>
        </div>
      </main>
    </div>
  )
}
