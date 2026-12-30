'use server'

import { createServerSupabaseClient } from '../../lib/supabaseServer'
import { requireAdmin } from '../../lib/requireAdmin'
import { createClient } from '@supabase/supabase-js'
import { revalidatePath } from 'next/cache'

// Client Supabase con i permessi Admin (Service Role) per saltare l'invio delle mail
const supabaseAdminUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseAdminKey =
  process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY

if (!supabaseAdminUrl || !supabaseAdminKey) {
  throw new Error(
    'Configura NEXT_PUBLIC_SUPABASE_URL e una chiave Supabase server-side.'
  )
}

const supabaseAdmin = createClient(
  supabaseAdminUrl,
  supabaseAdminKey
)

// 1. Recupera tutti i profili
export async function getUsers() {
  const supabase = await createServerSupabaseClient()

  const { data: profiles, error } = await supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Errore recupero utenti:', error)
    return []
  }

  return profiles
}

// 2. Crea un nuovo utente/partecipante SENZA INVIO EMAIL
export async function createUser(formData: FormData) {
  const admin = await requireAdmin()
  if (!admin.ok) return { success: false, error: admin.error }

  const username = formData.get('username') as string
  let password = formData.get('password') as string
  const role = (formData.get('role') as string) || 'user'
  const budget = parseInt((formData.get('budget') as string) || '500', 10)

  if (!username || !password) {
    return { success: false, error: 'Username e Password sono obbligatori' }
  }

  // Padding password per bypassare il minimo dei 6 caratteri
  if (password && password.length < 6) {
    password = password.padEnd(6, '0')
  }

  const internalEmail = `${username.toLowerCase().trim()}@fanta.local`

  // 💡 USIAMO admin.createUser INVECE DI signUp:
  // Non invia ALCUNA email e crea subito l'utente già confermato!
  const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
    email: internalEmail,
    password: password.trim(),
    email_confirm: true, // Auto-conferma senza inviare mail
  })

  if (authError) {
    return { success: false, error: authError.message }
  }

  if (authData.user) {
    const supabase = await createServerSupabaseClient()

    // Inserisci/Aggiorna profilo con budget e ruolo
    const { error: profileError } = await supabase.from('profiles').upsert({
      id: authData.user.id,
      username: username.trim(),
      role: role,
      budget: budget,
      email: internalEmail,
    })

    if (profileError) {
      return { success: false, error: profileError.message }
    }
  }

  revalidatePath('/admin/users')
  return { success: true }
}

// 4. Disabilita / riabilita un utente: non può più accedere e non conta nel numero di partecipanti
export async function setUserDisabled(userId: string, disabled: boolean) {
  const supabase = await createServerSupabaseClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'Non autorizzato' }

  const { data: caller } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (caller?.role !== 'admin') {
    return { success: false, error: 'Solo gli admin possono disabilitare un utente.' }
  }

  if (disabled && userId === user.id) {
    return { success: false, error: 'Non puoi disabilitare il tuo stesso account.' }
  }

  // Il ban in Auth impedisce login e rinnovo della sessione
  const { error: banError } = await supabaseAdmin.auth.admin.updateUserById(userId, {
    ban_duration: disabled ? '876000h' : 'none',
  })

  if (banError) {
    return { success: false, error: banError.message }
  }

  const { error: profileError } = await supabaseAdmin
    .from('profiles')
    .update({ is_disabled: disabled })
    .eq('id', userId)

  if (profileError) {
    await supabaseAdmin.auth.admin.updateUserById(userId, {
      ban_duration: disabled ? 'none' : '876000h',
    })
    return { success: false, error: profileError.message }
  }

  revalidatePath('/admin/users')
  return { success: true }
}

export async function setRosterPlayerToRelease(
  rosterPlayerId: string,
  toRelease: boolean
) {
  if (!rosterPlayerId || typeof toRelease !== 'boolean') {
    return { success: false, error: 'Richiesta non valida.' }
  }

  const supabase = await createServerSupabaseClient()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError || !user) {
    return { success: false, error: 'Devi accedere per modificare la rosa.' }
  }

  const { data: rosterPlayer, error: rosterError } = await supabaseAdmin
    .from('league_team_players')
    .select('id, team_id')
    .eq('id', rosterPlayerId)
    .maybeSingle()

  if (rosterError) {
    console.error('Errore verifica giocatore in rosa:', rosterError)
    return { success: false, error: 'Impossibile verificare il giocatore in rosa.' }
  }
  if (!rosterPlayer) {
    return { success: false, error: 'Giocatore in rosa non trovato.' }
  }

  const { data: team, error: teamError } = await supabaseAdmin
    .from('league_teams')
    .select('id')
    .eq('id', rosterPlayer.team_id)
    .eq('user_id', user.id)
    .maybeSingle()

  if (teamError) {
    console.error('Errore verifica proprietà della squadra:', teamError)
    return { success: false, error: 'Impossibile verificare la proprietà della squadra.' }
  }
  if (!team) {
    return { success: false, error: 'Non puoi modificare la rosa di un’altra squadra.' }
  }

  const { data: updatedPlayer, error: updateError } = await supabaseAdmin
    .from('league_team_players')
    .update({ to_release: toRelease })
    .eq('id', rosterPlayerId)
    .eq('team_id', team.id)
    .select('id')
    .maybeSingle()

  if (updateError) {
    console.error('Errore aggiornamento stato svincolo:', updateError)
    return { success: false, error: 'Impossibile aggiornare lo stato del giocatore.' }
  }
  if (!updatedPlayer) {
    return { success: false, error: 'Il giocatore non è più presente in questa rosa.' }
  }

  revalidatePath('/rosa')
  revalidatePath('/obiettivi')
  revalidatePath('/admin/gestione-rose')
  return { success: true }
}

// 3. Elimina un utente
export async function deleteUser(userId: string) {
  const admin = await requireAdmin()
  if (!admin.ok) return { success: false, error: admin.error }

  if (userId === admin.userId) {
    return { success: false, error: 'Non puoi eliminare il tuo stesso account.' }
  }

  // Eliminiamo l'utente anche da Auth con le API Admin
  const { error: authDeleteError } = await supabaseAdmin.auth.admin.deleteUser(userId)

  if (authDeleteError) {
    console.error('Errore eliminazione da Auth:', authDeleteError)
  }

  const supabase = await createServerSupabaseClient()
  const { error } = await supabase.from('profiles').delete().eq('id', userId)

  if (error) {
    return { success: false, error: error.message }
  }

  revalidatePath('/admin/users')
  return { success: true }
}