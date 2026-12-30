'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import {
  ArrowRight,
  Eye,
  EyeOff,
  LockKeyhole,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import { loginWithUsername } from '../actions/auth'

export default function LoginPage() {
  const router = useRouter()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [passwordVisible, setPasswordVisible] = useState(false)

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setLoading(true)

    try {
      const result = await loginWithUsername(username, password)

      if (result.success) {
        router.push('/')
        return
      }

      setError(result.error || 'Errore durante il login.')
    } catch (loginError) {
      console.error('Errore durante il login:', loginError)
      setError('Non è stato possibile completare l’accesso. Riprova.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4 py-10 text-foreground">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-48 left-1/2 h-[620px] w-[620px] -translate-x-1/2 rounded-full bg-primary/10 blur-[150px]" />
        <div className="absolute -bottom-48 -left-32 h-[440px] w-[440px] rounded-full bg-info/10 blur-[130px]" />
        <div className="absolute -right-36 top-1/3 h-[420px] w-[420px] rounded-full bg-accent/5 blur-[130px]" />
      </div>

      <div className="relative z-10 w-full max-w-[440px]">
        <header className="mb-8 text-center">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-2xl shadow-[0_0_40px_rgba(47,158,110,0.12)]">
            ⚽
          </div>
          <p className="text-4xl font-black tracking-tight text-white">
            Fanta<span className="text-primary">Asta</span>
          </p>
          <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-border bg-surface/70 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-muted">
            <ShieldCheck className="h-3.5 w-3.5 text-primary" />
            Area riservata della lega
          </div>
        </header>

        <section className="rounded-3xl border border-border bg-surface/90 p-6 shadow-2xl shadow-black/30 backdrop-blur-xl sm:p-8">
          <div className="mb-7">
            <h1 className="text-2xl font-black tracking-tight text-white">
              Bentornato in campo
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-2">
              Accedi con le credenziali della tua lega per continuare.
            </p>
          </div>

          {error && (
            <div
              id="login-error"
              role="alert"
              className="mb-5 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm font-medium text-danger"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-5">
            <div>
              <label
                htmlFor="username"
                className="mb-2 block text-xs font-bold text-muted"
              >
                Username
              </label>
              <div className="relative">
                <UserRound
                  aria-hidden="true"
                  className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-2"
                />
                <input
                  id="username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="Il tuo username"
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? 'login-error' : undefined}
                  className="w-full rounded-xl border border-border bg-background py-3.5 pl-11 pr-4 text-sm text-white outline-none transition placeholder:text-muted-2 focus:border-primary focus:ring-2 focus:ring-primary/15"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="password"
                className="mb-2 block text-xs font-bold text-muted"
              >
                Password
              </label>
              <div className="relative">
                <LockKeyhole
                  aria-hidden="true"
                  className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-2"
                />
                <input
                  id="password"
                  name="password"
                  type={passwordVisible ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="La tua password"
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? 'login-error' : undefined}
                  className="w-full rounded-xl border border-border bg-background py-3.5 pl-11 pr-12 text-sm text-white outline-none transition placeholder:text-muted-2 focus:border-primary focus:ring-2 focus:ring-primary/15"
                />
                <button
                  type="button"
                  onClick={() => setPasswordVisible((visible) => !visible)}
                  aria-label={passwordVisible ? 'Nascondi password' : 'Mostra password'}
                  className="absolute right-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted-2 transition hover:bg-surface-hover hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {passwordVisible ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3.5 text-sm font-black text-white shadow-lg shadow-primary/20 transition hover:bg-primary-hover active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? 'Accesso in corso...' : 'Accedi alla lega'}
              {!loading && <ArrowRight className="h-4 w-4" />}
            </button>
          </form>

          <footer className="mt-7 border-t border-border pt-5 text-center">
            <p className="text-xs leading-relaxed text-muted-2">
              Le iscrizioni vengono gestite direttamente
              dall&apos;amministratore della lega.
            </p>
          </footer>
        </section>

        <p className="mt-6 text-center text-[10px] font-bold uppercase tracking-[0.2em] text-muted-2">
          FantaAsta · Live Fantasy Football
        </p>
      </div>
    </main>
  )
}
