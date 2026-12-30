'use server'

import { createClient } from '@supabase/supabase-js'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export type UserProfile = {
  id: string
  username: string
  role: 'admin' | 'user'
  created_at: string
}

export type RosterImportRow = {
  player_id: string | number
  player_name?: string
  role?: string
  price?: number
}

export type StartNewSeasonOptions = {
  initialBudget?: number
  clearTargets?: boolean
  resetSettings?: boolean
}

export type ActionResult = {
  success: boolean
  error?: string
  importedCount?: number
}

export async function updateTeamBudget(
  teamId: string,
  newBudget: number
): Promise<ActionResult> {
  try {
    if (!teamId) {
      return { success: false, error: 'Squadra non valida.' }
    }

    const parsedBudget = Number(newBudget)
    if (Number.isNaN(parsedBudget) || parsedBudget < 0) {
      return { success: false, error: 'Il budget deve essere un numero valido >= 0.' }
    }

    const { error } = await supabaseAdmin
      .from('league_teams')
      .update({ budget: parsedBudget })
      .eq('id', teamId)

    if (error) {
      return { success: false, error: error.message }
    }

    return { success: true }
  } catch (err: any) {
    console.error('Errore durante updateTeamBudget:', err)
    return {
      success: false,
      error: err.message || 'Errore imprevisto durante l’aggiornamento del budget.',
    }
  }
}

export async function swapPlayerTeam(
  leagueTeamPlayerId: string,
  targetTeamId: string
): Promise<ActionResult> {
  try {
    const { error } = await supabaseAdmin
      .from('league_team_players')
      .update({ team_id: targetTeamId })
      .eq('id', leagueTeamPlayerId)

    if (error) {
      return { success: false, error: error.message }
    }

    return { success: true }
  } catch (err: any) {
    console.error('Errore durante lo scambio del giocatore:', err)
    return {
      success: false,
      error: err.message || 'Errore imprevisto durante lo scambio.',
    }
  }
}

export async function swapPlayersBetweenTeams(
  playerInSourceTeamId: string,
  playerInTargetTeamId: string
): Promise<ActionResult> {
  try {
    const { data: tpSource, error: errSource } = await supabaseAdmin
      .from('league_team_players')
      .select('id, team_id, player_id, price, players(role)')
      .eq('id', playerInSourceTeamId)
      .single()

    if (errSource || !tpSource) {
      throw new Error('Giocatore di partenza in rosa non trovato.')
    }

    const { data: tpTarget, error: errTarget } = await supabaseAdmin
      .from('league_team_players')
      .select('id, team_id, player_id, price, players(role)')
      .eq('id', playerInTargetTeamId)
      .single()

    if (errTarget || !tpTarget) {
      throw new Error('Giocatore di arrivo in rosa non trovato.')
    }

    const teamSourceId = tpSource.team_id
    const teamTargetId = tpTarget.team_id

    if (teamSourceId === teamTargetId) {
      return {
        success: false,
        error: 'Non puoi scambiare giocatori appartenenti alla stessa squadra.',
      }
    }

    const rawSourcePlayer = tpSource.players
    const rawTargetPlayer = tpTarget.players
    const roleSource = Array.isArray(rawSourcePlayer)
      ? rawSourcePlayer[0]?.role
      : (rawSourcePlayer as any)?.role
    const roleTarget = Array.isArray(rawTargetPlayer)
      ? rawTargetPlayer[0]?.role
      : (rawTargetPlayer as any)?.role

    if (
      roleSource &&
      roleTarget &&
      roleSource.toLowerCase() !== roleTarget.toLowerCase()
    ) {
      return {
        success: false,
        error: 'Lo scambio deve avvenire tra giocatori dello stesso ruolo.',
      }
    }

    const priceSource = Number(tpSource.price || 0)
    const priceTarget = Number(tpTarget.price || 0)

    const { data: teamSourceData, error: tsError } = await supabaseAdmin
      .from('league_teams')
      .select('budget')
      .eq('id', teamSourceId)
      .single()

    if (tsError || !teamSourceData) {
      throw new Error('Squadra di partenza non trovata.')
    }

    const { data: teamTargetData, error: ttError } = await supabaseAdmin
      .from('league_teams')
      .select('budget')
      .eq('id', teamTargetId)
      .single()

    if (ttError || !teamTargetData) {
      throw new Error('Squadra di arrivo non trovata.')
    }

    const diffSource = priceSource - priceTarget
    const newBudgetSource = Number(teamSourceData.budget || 0) + diffSource
    const newBudgetTarget = Number(teamTargetData.budget || 0) - diffSource

    if (newBudgetSource < 0 || newBudgetTarget < 0) {
      return {
        success: false,
        error: 'Budget insufficiente per applicare il conguaglio dello scambio.',
      }
    }

    const { error: updateErrorA } = await supabaseAdmin
      .from('league_team_players')
      .update({ team_id: teamTargetId, price: priceSource })
      .eq('id', playerInSourceTeamId)

    if (updateErrorA) throw updateErrorA

    const { error: updateErrorB } = await supabaseAdmin
      .from('league_team_players')
      .update({ team_id: teamSourceId, price: priceTarget })
      .eq('id', playerInTargetTeamId)

    if (updateErrorB) {
      await supabaseAdmin
        .from('league_team_players')
        .update({ team_id: teamSourceId, price: priceSource })
        .eq('id', playerInSourceTeamId)
      throw updateErrorB
    }

    const { error: updateBudgetSourceError } = await supabaseAdmin
      .from('league_teams')
      .update({ budget: newBudgetSource })
      .eq('id', teamSourceId)

    if (updateBudgetSourceError) throw updateBudgetSourceError

    const { error: updateBudgetTargetError } = await supabaseAdmin
      .from('league_teams')
      .update({ budget: newBudgetTarget })
      .eq('id', teamTargetId)

    if (updateBudgetTargetError) throw updateBudgetTargetError

    return { success: true }
  } catch (err: any) {
    console.error('Errore durante lo scambio dei giocatori:', err)
    return {
      success: false,
      error: err.message || 'Errore imprevisto durante lo scambio.',
    }
  }
}

export async function releasePlayer(
  teamPlayerId: string,
  actionType: 'refund' | 'swap',
  newPlayerId?: string
): Promise<ActionResult> {
  try {
    const { data: teamPlayer, error: tpError } = await supabaseAdmin
      .from('league_team_players')
      .select('id, team_id, price, player_id, players(role)')
      .eq('id', teamPlayerId)
      .single()

    if (tpError || !teamPlayer) {
      throw new Error('Giocatore in rosa non trovato.')
    }

    const teamId = teamPlayer.team_id
    const refundedPrice = Number(teamPlayer.price || 0)

    const rawPlayers = teamPlayer.players
    const currentRole = Array.isArray(rawPlayers)
      ? rawPlayers[0]?.role
      : (rawPlayers as any)?.role

    const { data: teamData, error: teamError } = await supabaseAdmin
      .from('league_teams')
      .select('budget')
      .eq('id', teamId)
      .single()

    if (teamError || !teamData) {
      throw new Error('Squadra non trovata.')
    }

    let newBudget = Number(teamData.budget || 0) + refundedPrice

    if (actionType === 'swap') {
      if (!newPlayerId) {
        throw new Error('Seleziona un giocatore di rimpiazzo.')
      }

      const { data: newPlayer, error: npError } = await supabaseAdmin
        .from('players')
        .select('*')
        .eq('id', newPlayerId)
        .single()

      if (npError || !newPlayer) {
        throw new Error('Nuovo giocatore non trovato.')
      }

      if (
        currentRole &&
        newPlayer.role &&
        newPlayer.role.toLowerCase() !== currentRole.toLowerCase()
      ) {
        return {
          success: false,
          error: `Il giocatore di rimpiazzo deve essere dello stesso ruolo (${currentRole}).`,
        }
      }

      const playerName =
        (newPlayer as any).name ||
        (newPlayer as any).nome ||
        (newPlayer as any).full_name ||
        'Giocatore Sconosciuto'

      const { data: leagueSettings } = await supabaseAdmin
        .from('league_settings')
        .select('swap_replacement_match_price')
        .single()

      const matchPrice = leagueSettings?.swap_replacement_match_price === true
      const newPlayerCost = matchPrice ? refundedPrice : 1

      if (newBudget < newPlayerCost) {
        return {
          success: false,
          error: `Budget insufficiente per acquistare il rimpiazzo a ${newPlayerCost} credit${newPlayerCost === 1 ? 'o' : 'i'}.`,
        }
      }

      newBudget -= newPlayerCost

      const { error: insertError } = await supabaseAdmin
        .from('league_team_players')
        .insert({
          team_id: teamId,
          player_id: newPlayerId,
          price: newPlayerCost,
          player_name: playerName,
          role: newPlayer.role,
          to_release: false,
        })

      if (insertError) throw insertError
    }

    const { error: deleteError } = await supabaseAdmin
      .from('league_team_players')
      .delete()
      .eq('id', teamPlayerId)

    if (deleteError) throw deleteError

    const { error: updateBudgetError } = await supabaseAdmin
      .from('league_teams')
      .update({ budget: newBudget })
      .eq('id', teamId)

    if (updateBudgetError) throw updateBudgetError

    return { success: true }
  } catch (err: any) {
    console.error('Errore durante lo svincolo:', err)
    return { success: false, error: err.message || 'Errore imprevisto.' }
  }
}

export async function importTeamRoster(
  teamId: string,
  rows: RosterImportRow[],
  options?: { replaceExisting?: boolean }
): Promise<ActionResult> {
  try {
    if (!teamId) {
      return { success: false, error: 'Squadra non valida.' }
    }

    if (!Array.isArray(rows) || rows.length === 0) {
      return { success: false, error: 'Nessun giocatore da importare.' }
    }

    const playerIds = Array.from(
      new Set(rows.map((r) => String(r.player_id)).filter(Boolean))
    )

    const { data: playersData, error: playersError } = await supabaseAdmin
      .from('players')
      .select('*')
      .in('id', playerIds)

    if (playersError) throw playersError

    const playerMap = new Map<string, any>(
      (playersData || []).map((p) => [String(p.id), p])
    )

    if (options?.replaceExisting) {
      const { error: deleteError } = await supabaseAdmin
        .from('league_team_players')
        .delete()
        .eq('team_id', teamId)

      if (deleteError) throw deleteError
    }

    const payload = rows.map((row) => {
      const dbPlayer = playerMap.get(String(row.player_id))
      const playerName =
        row.player_name ||
        dbPlayer?.name ||
        dbPlayer?.nome ||
        dbPlayer?.full_name ||
        'Giocatore Sconosciuto'

      return {
        team_id: teamId,
        player_id: row.player_id,
        player_name: playerName,
        role: row.role || dbPlayer?.role || null,
        price: Number(row.price ?? 0),
        to_release: false,
      }
    })

    const { error: insertError } = await supabaseAdmin
      .from('league_team_players')
      .insert(payload)

    if (insertError) throw insertError

    return { success: true, importedCount: payload.length }
  } catch (err: any) {
    console.error('Errore durante importTeamRoster:', err)
    return {
      success: false,
      error:
        err.message || 'Errore imprevisto durante l’importazione della rosa.',
    }
  }
}

export async function startNewSeason(
  options?: StartNewSeasonOptions
): Promise<ActionResult> {
  try {
    const { data: leagueSettings } = await supabaseAdmin
      .from('league_settings')
      .select('id, initial_budget')
      .limit(1)
      .maybeSingle()

    const budgetToApply = Number(
      options?.initialBudget ?? leagueSettings?.initial_budget ?? 500
    )

    const { error: deleteRosterError } = await supabaseAdmin
      .from('league_team_players')
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000')

    if (deleteRosterError) throw deleteRosterError

    const { error: resetTeamsError } = await supabaseAdmin
      .from('league_teams')
      .update({ budget: budgetToApply })
      .neq('id', '00000000-0000-0000-0000-000000000000')

    if (resetTeamsError) throw resetTeamsError

    if (options?.clearTargets) {
      const { error: deleteTargetsError } = await supabaseAdmin
        .from('user_targets')
        .delete()
        .neq('id', '00000000-0000-0000-0000-000000000000')

      if (deleteTargetsError) throw deleteTargetsError
    }

    if (options?.resetSettings && leagueSettings?.id) {
      const { error: resetSettingsError } = await supabaseAdmin
        .from('league_settings')
        .update({ swap_replacement_match_price: false })
        .eq('id', leagueSettings.id)

      if (resetSettingsError) throw resetSettingsError
    }

    return { success: true }
  } catch (err: any) {
    console.error('Errore durante startNewSeason:', err)
    return {
      success: false,
      error:
        err.message ||
        'Errore imprevisto durante l’avvio della nuova stagione.',
    }
  }
}

export async function getUsers(): Promise<UserProfile[]> {
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, username, role, created_at')
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Errore durante il recupero degli utenti:', error)
    return []
  }

  return data as UserProfile[]
}

export async function createDirectUser(params: {
  username: string
  password: string
  role: 'admin' | 'user'
}): Promise<ActionResult> {
  const { username, password, role } = params
  const internalEmail = `${username.toLowerCase().trim()}@fanta.local`

  const { data, error: authError } = await supabaseAdmin.auth.admin.createUser({
    email: internalEmail,
    password,
    email_confirm: true,
    user_metadata: { username },
  })

  if (authError) {
    if (authError.message.includes('already registered')) {
      return { success: false, error: 'Questo Username è già in uso!' }
    }
    return { success: false, error: authError.message }
  }

  if (data.user) {
    const { error: profileError } = await supabaseAdmin
      .from('profiles')
      .update({ username, role })
      .eq('id', data.user.id)

    if (profileError) {
      return { success: false, error: profileError.message }
    }
  }

  return { success: true }
}

export async function deleteUserByAdmin(userId: string): Promise<ActionResult> {
  const { error } = await supabaseAdmin.auth.admin.deleteUser(userId)

  if (error) {
    return { success: false, error: error.message }
  }

  return { success: true }
}