import { createServerSupabaseClient } from './supabaseServer'

// Server actions are public endpoints: every privileged action must verify the caller is an admin.
export async function requireAdmin(): Promise<
  { ok: true; userId: string } | { ok: false; error: string }
> {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return { ok: false, error: 'Non autorizzato' }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (profile?.role !== 'admin') {
    return { ok: false, error: 'Accesso negato: richiesto ruolo admin.' }
  }

  return { ok: true, userId: user.id }
}
