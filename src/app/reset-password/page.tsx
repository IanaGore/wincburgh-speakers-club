import { resetPassword } from './actions'
import NavbarServer from '@/components/NavbarServer'

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ message?: string }> }) {
  const resolvedParams = await searchParams;

  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: "100vh" }}>
      <NavbarServer />
      <main id="main-content" style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: "2rem 1rem" }}>
        <div className="wsc-card" style={{ padding: "2.5rem", width: "100%", maxWidth: "420px", boxShadow: "var(--shadow-md)" }}>
          <h1 style={{ textAlign: "center", fontSize: "2rem", marginBottom: "0.5rem" }}>New Password</h1>
          <p style={{ textAlign: "center", color: "var(--ink-3)", marginBottom: "1.75rem", fontSize: "0.95rem" }}>Enter your new secure password</p>

          {resolvedParams.message && (
            <p role="alert" style={{ color: "oklch(0.45 0.18 25)", background: "oklch(0.95 0.04 25)", padding: "0.75rem 1rem", borderRadius: "var(--r-md)", marginBottom: "1rem", textAlign: "center", fontSize: "0.9rem" }}>
              {resolvedParams.message}
            </p>
          )}

          <form action={resetPassword} style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            <div>
              <label htmlFor="password" className="wsc-label">New Password</label>
              <input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required className="wsc-input" placeholder="At least 8 characters" />
            </div>
            <button type="submit" className="wsc-btn wsc-btn-primary" style={{ marginTop: "0.5rem", width: "100%" }}>Save New Password</button>
          </form>
        </div>
      </main>
    </div>
  )
}
