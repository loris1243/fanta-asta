'use server'

import { createServerSupabaseClient } from '../../lib/supabaseServer'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'

export async function loginWithUsername(username: string, password: string) {
  const supabase = await createServerSupabaseClient()

  // Applica lo stesso padding usato in fase di creazione se la password è corta
  let processedPassword = password.trim()
  if (processedPassword.length < 6) {
    processedPassword = processedPassword.padEnd(6, '0')
  }

  // Genera l'email interna
  const internalEmail = `${username.toLowerCase().trim()}@fanta.local`

  const { data, error } = await supabase.auth.signInWithPassword({
    email: internalEmail,
    password: processedPassword.trim(),
  })

  if (error) {
    console.error('Errore Login Supabase:', {
      name: error.name,
      message: error.message,
      status: error.status,
      code: error.code,
    })
    if (error.message?.toLowerCase().includes('banned')) {
      return { success: false, error: 'Account disabilitato. Contatta un amministratore.' }
    }
    const detail = error.message || error.code || error.name || 'errore sconosciuto'
    return { success: false, error: `Errore Supabase: ${detail}` }
  }

  return { success: true, user: data.user }
}

export async function getCurrentUser() {
  try {
    const supabase = await createServerSupabaseClient()
    const { data: { user: authUser }, error: authError } = await supabase.auth.getUser()

    if (authError || !authUser) {
      return null
    }

    // Se hai una tabella "profiles" o "users" collegata dove salvi username, ruolo e budget:
    const { data: profile } = await supabase
      .from('profiles') // Assicurati che si chiami così, oppure adatta il nome della tabella utenti
      .select('*')
      .eq('id', authUser.id)
      .single()

    return {
      id: authUser.id,
      username: profile?.username || authUser.email?.split('@')[0] || 'Utente',
      role: profile?.role || 'user',
      budget: profile?.budget ?? 500,
    }
  } catch (error) {
    console.error('Errore in getCurrentUser:', error)
    return null
  }
}

export async function logout() {
  const supabase = await createServerSupabaseClient()

  await supabase.auth.signOut()
  revalidatePath('/', 'layout')
  redirect('/login')
}