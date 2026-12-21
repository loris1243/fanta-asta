'use client'

import { useEffect, useState } from 'react'
import { Check, RefreshCw, Sparkles } from 'lucide-react'
import { supabase } from '../lib/supabaseClient'
import { CURRENT_RELEASE } from '../lib/releaseNotes'

export default function ReleaseNotesModal() {
  const [userId, setUserId] = useState<string | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [retryCount, setRetryCount] = useState(0)

  useEffect(() => {
    let isActive = true

    async function checkReleaseReadStatus() {
      try {
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser()

        if (userError) throw userError
        if (!user) return

        const { data, error } = await supabase
          .from('user_release_reads')
          .select('release_id')
          .eq('user_id', user.id)
          .eq('release_id', CURRENT_RELEASE.id)
          .maybeSingle()

        if (error) throw error
        if (!isActive) return

        setUserId(user.id)
        setIsOpen(!data)
        setErrorMessage(null)
      } catch (error) {
        console.error('Errore durante il controllo delle novità:', error)
        if (isActive) {
          setErrorMessage('Impossibile verificare le novità della release.')
        }
      }
    }

    void checkReleaseReadStatus()

    return () => {
      isActive = false
    }
  }, [retryCount])

  const markAsRead = async () => {
    if (!userId) return

    setIsSaving(true)
    setErrorMessage(null)

    try {
      const { error } = await supabase
        .from('user_release_reads')
        .upsert(
          {
            user_id: userId,
            release_id: CURRENT_RELEASE.id,
            read_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,release_id' }
        )

      if (error) throw error
      setIsOpen(false)
    } catch (error) {
      console.error('Errore durante il salvataggio della lettura:', error)
      setErrorMessage('Non è stato possibile salvare la lettura. Riprova.')
    } finally {
      setIsSaving(false)
    }
  }

  if (isOpen) {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
        <section
          role="dialog"
          aria-modal="true"
          aria-labelledby="release-notes-title"
          className="w-full max-w-lg rounded-2xl border border-primary/30 bg-surface-elevated p-6 shadow-2xl md:p-8"
        >
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-primary/20 bg-primary/10">
              <Sparkles className="h-5 w-5 text-primary" />
            </div>
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.18em] text-primary">
                Novità · {CURRENT_RELEASE.date}
              </p>
              <h2
                id="release-notes-title"
                className="mt-1 text-xl font-black text-white"
              >
                {CURRENT_RELEASE.title}
              </h2>
            </div>
          </div>

          <ul className="space-y-3">
            {CURRENT_RELEASE.items.map((item) => (
              <li key={item} className="flex gap-3 text-sm leading-relaxed text-muted">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                <span>{item}</span>
              </li>
            ))}
          </ul>

          {errorMessage && (
            <p role="alert" className="mt-4 text-xs font-semibold text-danger">
              {errorMessage}
            </p>
          )}

          <button
            type="button"
            onClick={markAsRead}
            disabled={isSaving || !userId}
            className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white transition hover:bg-primary-hover disabled:cursor-wait disabled:opacity-60"
          >
            {isSaving && <RefreshCw className="h-4 w-4 animate-spin" />}
            {isSaving ? 'Salvataggio...' : 'Ho letto'}
          </button>
        </section>
      </div>
    )
  }

  if (errorMessage) {
    return (
      <div
        role="alert"
        className="fixed bottom-4 right-4 z-[100] flex max-w-sm items-center gap-3 rounded-xl border border-danger/30 bg-surface-elevated p-4 shadow-xl"
      >
        <p className="text-xs text-danger">{errorMessage}</p>
        <button
          type="button"
          onClick={() => {
            setErrorMessage(null)
            setRetryCount((count) => count + 1)
          }}
          className="shrink-0 rounded-lg border border-border px-3 py-2 text-xs font-bold text-white hover:bg-surface-hover"
        >
          Riprova
        </button>
      </div>
    )
  }

  return null
}
