'use server'

import { createServerSupabaseClient } from '../../lib/supabaseServer'
import { createClient } from '@supabase/supabase-js'
import { revalidatePath } from 'next/cache'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// Deletes the auction and everything related to it. For real auctions the budgets spent
// during the auction are refunded, so the league goes back to how it was before it started.
export async function terminateAuction(auctionId: string) {
  try {
    const supabase = await createServerSupabaseClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { success: false, error: 'Non autorizzato' }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()

    if (profile?.role !== 'admin') {
      return { success: false, error: 'Solo gli admin possono terminare un\'asta' }
    }

    const { data: auction, error: auctionError } = await supabaseAdmin
      .from('auctions')
      .select('*')
      .eq('id', auctionId)
      .maybeSingle()

    if (auctionError) throw auctionError
    if (!auction) return { success: false, error: 'Asta non trovata.' }

    if (auction.is_demo) {
      const { error: demoPlayersError } = await supabaseAdmin
        .from('demo_team_players').delete().eq('auction_id', auctionId)
      if (demoPlayersError) throw demoPlayersError

      const { error: demoTxError } = await supabaseAdmin
        .from('demo_auction_transactions').delete().eq('auction_id', auctionId)
      if (demoTxError) throw demoTxError
    } else {
      const { data: purchases, error: purchasesError } = await supabaseAdmin
        .from('league_team_players')
        .select('team_id, price')
        .eq('auction_id', auctionId)

      if (purchasesError) throw purchasesError

      const spentByTeam: Record<string, number> = {}
      ; (purchases || []).forEach((row: any) => {
        spentByTeam[row.team_id] = (spentByTeam[row.team_id] || 0) + (row.price || 0)
      })

      for (const [teamId, spent] of Object.entries(spentByTeam)) {
        const { data: team, error: teamError } = await supabaseAdmin
          .from('league_teams')
          .select('budget')
          .eq('id', teamId)
          .maybeSingle()

        if (teamError) throw teamError
        if (!team) continue

        const { error: refundError } = await supabaseAdmin
          .from('league_teams')
          .update({ budget: (team.budget || 0) + spent })
          .eq('id', teamId)

        if (refundError) throw refundError
      }

      const { error: playersError } = await supabaseAdmin
        .from('league_team_players').delete().eq('auction_id', auctionId)
      if (playersError) throw playersError

      const { error: txError } = await supabaseAdmin
        .from('auction_transactions').delete().eq('auction_id', auctionId)
      if (txError) throw txError
    }

    // Bids and withdrawals reference nominations, so they go first
    for (const table of [
      'auction_bids',
      'auction_withdrawals',
      'auction_nominations',
      'auction_participants',
    ]) {
      const { error } = await supabaseAdmin.from(table).delete().eq('auction_id', auctionId)
      if (error) throw error
    }

    const { error: deleteError } = await supabaseAdmin
      .from('auctions').delete().eq('id', auctionId)
    if (deleteError) throw deleteError

    revalidatePath('/')
    return { success: true }
  } catch (err: any) {
    console.error('Errore durante la terminazione dell\'asta:', err)
    return { success: false, error: err.message || 'Errore imprevisto.' }
  }
}

export async function createAuction(isDemo = false) {
  const supabase = await createServerSupabaseClient()

  // Verifica che l'utente sia admin
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'Non autorizzato' }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (profile?.role !== 'admin') {
    return { success: false, error: 'Solo gli admin possono avviare un asta' }
  }

  // Crea la testata nella tabella padre "auctions"
  const { data, error } = await supabase
    .from('auctions')
    .insert(isDemo ? { status: 'nuova', is_demo: true } : { status: 'nuova' })
    .select()
    .single()

  if (error) {
    console.error('Errore creazione asta padre:', error)
    return { success: false, error: error.message }
  }

  revalidatePath('/')
  return { success: true, auction: data }
}