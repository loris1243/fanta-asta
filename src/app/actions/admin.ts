'use server'

import { createClient } from '@supabase/supabase-js'
import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { createServerSupabaseClient } from '../../lib/supabaseServer'
import { requireAdmin } from '../../lib/requireAdmin'
import { calculateReleaseRefund } from '../../lib/releaseRefund'
import type { RosterCsvRow } from '../../lib/rosterCsv'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SECRET_KEY!
)

export type UserProfile = {
  id: string
  username: string
  role: 'admin' | 'user'
  created_at: string
}

type TeamRosterImportResult =
  | {
      success: true
      inserted: number
      totalCost: number
      remainingBudget: number
    }
  | { success: false; error: string }

export async function updateTeamBudget(teamId: string, newBudget: number) {
  try {
    if (!Number.isInteger(newBudget) || newBudget < 0) {
      return { success: false, error: 'Il budget deve essere un numero intero non negativo.' }
    }

    const supabase = await createServerSupabaseClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { success: false, error: 'Non autorizzato' }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()

    if (profile?.role !== 'admin') {
      return { success: false, error: 'Solo gli admin possono modificare il budget.' }
    }

    const { data, error } = await supabaseAdmin
      .from('league_teams')
      .update({ budget: newBudget })
      .eq('id', teamId)
      .select('id')

    if (error) return { success: false, error: error.message }
    if (!data || data.length === 0) return { success: false, error: 'Squadra non trovata.' }

    return { success: true }
  } catch (err: any) {
    console.error('Errore durante l\'aggiornamento del budget:', err)
    return { success: false, error: err.message || 'Errore imprevisto.' }
  }
}

// Tables wiped by a new season, in an order that respects foreign keys.
// `key` is a column that is never null, used to match every row; `optional` tables may not exist yet.
const NEW_SEASON_TABLES: { table: string; key: string; optional?: boolean }[] = [
  { table: 'league_team_players', key: 'id' },
  { table: 'auction_transactions', key: 'id' },
  { table: 'auction_bids', key: 'id' },
  { table: 'auction_withdrawals', key: 'id' },
  { table: 'auction_nominations', key: 'id' },
  { table: 'auction_participants', key: 'auction_id' },
  { table: 'demo_team_players', key: 'id', optional: true },
  { table: 'demo_auction_transactions', key: 'id', optional: true },
  { table: 'auctions', key: 'id' },
  { table: 'user_targets', key: 'id' },
  { table: 'players', key: 'id' },
  { table: 'league_teams', key: 'id' },
]

// On localhost the operation is a dry run: every step is only logged, nothing touches the database.
export async function startNewSeason(newLeagueName: string) {
  const log: string[] = []

  try {
    const leagueName = (newLeagueName || '').trim()
    if (!leagueName) {
      return { success: false, dryRun: false, log, error: 'Inserisci il nome della nuova lega.' }
    }

    const supabase = await createServerSupabaseClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { success: false, dryRun: false, log, error: 'Non autorizzato' }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()

    if (profile?.role !== 'admin') {
      return { success: false, dryRun: false, log, error: 'Solo gli admin possono avviare una nuova stagione.' }
    }

    const host = ((await headers()).get('host') || '').split(':')[0]
    const dryRun = host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
    const prefix = dryRun ? '[DRY-RUN]' : '[NEW-SEASON]'

    const record = (message: string) => {
      const line = `${prefix} ${message}`
      log.push(line)
      console.log(line)
    }

    record(`Nuova stagione avviata da ${user.id} (host: ${host})`)
    if (dryRun) record('Ambiente locale: nessuna operazione verrà eseguita sul database.')

    for (const { table, key, optional } of NEW_SEASON_TABLES) {
      if (dryRun) {
        record(`DELETE FROM ${table} (tutte le righe)`)
        continue
      }

      const { error } = await supabaseAdmin.from(table).delete().not(key, 'is', null)

      if (error) {
        if (optional) {
          record(`SKIP ${table}: ${error.message}`)
          continue
        }
        record(`ERRORE su ${table}: ${error.message}`)
        throw error
      }

      record(`DELETE FROM ${table} completato`)
    }

    if (dryRun) {
      record(`UPDATE league_settings SET league_name = '${leagueName}'`)
    } else {
      const { error } = await supabaseAdmin
        .from('league_settings')
        .update({ league_name: leagueName })
        .not('id', 'is', null)

      if (error) {
        record(`ERRORE su league_settings: ${error.message}`)
        throw error
      }

      record(`UPDATE league_settings: nome lega impostato a '${leagueName}'`)
      revalidatePath('/', 'layout')
    }

    record('Nuova stagione completata.')
    return { success: true, dryRun, log }
  } catch (err: any) {
    console.error('Errore durante la creazione della nuova stagione:', err)
    return { success: false, dryRun: false, log, error: err.message || 'Errore imprevisto.' }
  }
}

export async function swapPlayerTeam(leagueTeamPlayerId: string, targetTeamId: string) {
  const admin = await requireAdmin()
  if (!admin.ok) return { success: false, error: admin.error }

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
    return { success: false, error: err.message || 'Errore imprevisto durante lo scambio.' }
  }
}

export async function swapPlayersBetweenTeams(
  playerInSourceTeamId: string, // ID del record league_team_players del giocatore che cedi
  playerInTargetTeamId: string  // ID del record league_team_players del giocatore che ricevi in cambio
) {
  const admin = await requireAdmin()
  if (!admin.ok) return { success: false, error: admin.error }

  try {
    // 1. Recupera i dettagli e il prezzo del primo giocatore e la sua squadra
    const { data: tpSource, error: errSource } = await supabaseAdmin
      .from('league_team_players')
      .select('id, team_id, player_id, price, players(role)')
      .eq('id', playerInSourceTeamId)
      .single()

    if (errSource || !tpSource) throw new Error('Giocatore di partenza in rosa non trovato.')

    // 2. Recupera i dettagli e il prezzo del secondo giocatore e la sua squadra
    const { data: tpTarget, error: errTarget } = await supabaseAdmin
      .from('league_team_players')
      .select('id, team_id, player_id, price, players(role)')
      .eq('id', playerInTargetTeamId)
      .single()

    if (errTarget || !tpTarget) throw new Error('Giocatore di arrivo in rosa non trovato.')

    const teamSourceId = tpSource.team_id
    const teamTargetId = tpTarget.team_id

    if (teamSourceId === teamTargetId) {
      return { success: false, error: 'Non puoi scambiare giocatori appartenenti alla stessa squadra.' }
    }

    // Controllo sui ruoli (lo scambio deve avvenire tra ruoli uguali)
    const roleSource = (tpSource.players as any)?.role
    const roleTarget = (tpTarget.players as any)?.role
    if (roleSource && roleTarget && roleSource !== roleTarget) {
      return { success: false, error: 'Lo scambio deve avvenire tra giocatori dello stesso ruolo.' }
    }

    const priceSource = tpSource.price // Es. 30
    const priceTarget = tpTarget.price // Es. 20

    // 3. Recupera i budget attuali delle due squadre
    const { data: teamSourceData, error: tsError } = await supabaseAdmin
      .from('league_teams')
      .select('budget')
      .eq('id', teamSourceId)
      .single()

    if (tsError || !teamSourceData) throw new Error('Squadra di partenza non trovata.')

    const { data: teamTargetData, error: ttError } = await supabaseAdmin
      .from('league_teams')
      .select('budget')
      .eq('id', teamTargetId)
      .single()

    if (ttError || !teamTargetData) throw new Error('Squadra di arrivo non trovata.')

    // Calcolo della differenza economica
    // Esempio: se source cede un giocatore da 30 e prende uno da 20, la differenza è (20 - 30) = -10 crediti (quindi recupera 10 crediti di conguaglio o viceversa)
    // Riformuliamo chiaramente: 
    // La Squadra Source cede il suo giocatore (valore priceSource) e prende quello di Target (valore priceTarget).
    // Nuova spesa per Source = priceTarget (invece di priceSource). Variazione budget Source = + (priceSource - priceTarget).
    // Nuova spesa per Target = priceSource (invece di priceTarget). Variazione budget Target = + (priceTarget - priceSource).
    
    const diffSource = priceSource - priceTarget // Es. 30 - 20 = 10 (crediti che tornano o si muovono)
    const newBudgetSource = teamSourceData.budget + diffSource
    const newBudgetTarget = teamTargetData.budget - diffSource

    // 4. Esegue l'aggiornamento dei team_id mantenendo i prezzi originali dei cartellini (o gestendo il conguaglio)
    // Nota: Se il giocatore si sposta mantenendo il proprio prezzo originario con cui è stato pagato:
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
      // Rollback del primo in caso di errore
      await supabaseAdmin
        .from('league_team_players')
        .update({ team_id: teamSourceId, price: priceSource })
        .eq('id', playerInSourceTeamId)
      throw updateErrorB
    }

    // 5. Aggiorna i budget delle due squadre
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
    return { success: false, error: err.message || 'Errore imprevisto durante lo scambio.' }
  }
}

export async function releasePlayer(teamPlayerId: string, actionType: 'refund' | 'swap', newPlayerId?: string) {
  const admin = await requireAdmin()
  if (!admin.ok) return { success: false, error: admin.error }

  try {
    // 1. Recupera i dettagli del giocatore attualmente in rosa
    const { data: teamPlayer, error: tpError } = await supabaseAdmin
      .from('league_team_players')
      .select('id, team_id, price, player_id, players(role, is_out)')
      .eq('id', teamPlayerId)
      .single()

    if (tpError || !teamPlayer) throw new Error('Giocatore in rosa non trovato.')

    const teamId = teamPlayer.team_id
    const purchasePrice = teamPlayer.price

    // Estrai correttamente il ruolo gestendo il ritorno come array o oggetto di Supabase
    const rawPlayers = teamPlayer.players
    const currentRole = Array.isArray(rawPlayers) ? rawPlayers[0]?.role : (rawPlayers as any)?.role
    const isOut = Array.isArray(rawPlayers)
      ? rawPlayers[0]?.is_out === true
      : (rawPlayers as any)?.is_out === true
    const refundAmount = calculateReleaseRefund(purchasePrice, isOut)

    // 2. Recupera la squadra per aggiornare il budget
    const { data: teamData, error: teamError } = await supabaseAdmin
      .from('league_teams')
      .select('budget')
      .eq('id', teamId)
      .single()

    if (teamError || !teamData) throw new Error('Squadra non trovata.')

    let newBudget = teamData.budget + refundAmount

    // 3. Gestione dello scambio con un giocatore non assegnato (se scelto)
    if (actionType === 'swap') {
      if (!newPlayerId) throw new Error('Seleziona un giocatore di rimpiazzo.')

      // Verifica che il nuovo giocatore esista e recuperane il ruolo
      const { data: newPlayer, error: npError } = await supabaseAdmin
        .from('players')
        .select('*')
        .eq('id', newPlayerId)
        .single()

      if (npError || !newPlayer) throw new Error('Nuovo giocatore non trovato.')
      
      // Controllo rigoroso del ruolo (assicurati che nel DB siano scritti nello stesso formato, es. 'C' o 'Centrocampista')
      // if (newPlayer.role !== currentRole) {
      //   return { success: false, error: `Il giocatore di rimpiazzo deve essere dello stesso ruolo (${currentRole || 'N/D'}).` }
      // }

      const playerName = (newPlayer as any).name || (newPlayer as any).nome || (newPlayer as any).full_name || 'Giocatore Sconosciuto'

      // Recupera dalle impostazioni lega la modalità di prezzo del rimpiazzo
      const { data: leagueSettings } = await supabaseAdmin
        .from('league_settings')
        .select('swap_replacement_match_price')
        .single()

      const matchPrice = leagueSettings?.swap_replacement_match_price === true

      // Il nuovo giocatore costa quanto il giocatore svincolato (se l'opzione è attiva), altrimenti 1 credito fisso
      const newPlayerCost = matchPrice ? purchasePrice : 1
      if (newBudget < newPlayerCost) {
        return { success: false, error: `Budget insufficiente per acquistare il rimpiazzo a ${newPlayerCost} credit${newPlayerCost === 1 ? 'o' : 'i'}.` }
      }

      newBudget -= newPlayerCost

      // Inserisci il nuovo giocatore nella rosa della squadra
      const { error: insertError } = await supabaseAdmin
        .from('league_team_players')
        .insert({
          team_id: teamId,
          player_id: newPlayerId,
          price: newPlayerCost,
          player_name: playerName,
          role: newPlayer.role
        })

      if (insertError) throw insertError
    }

    // 4. Rimuovi il vecchio giocatore dalla rosa
    const { error: deleteError } = await supabaseAdmin
      .from('league_team_players')
      .delete()
      .eq('id', teamPlayerId)

    if (deleteError) throw deleteError

    // 5. Aggiorna il budget della squadra
    const { error: updateBudgetError } = await supabaseAdmin
      .from('league_teams')
      .update({ budget: newBudget })
      .eq('id', teamId)

    if (updateBudgetError) throw updateBudgetError

    return { success: true, refundAmount }
  } catch (err: any) {
    console.error('Errore durante lo svincolo:', err)
    return { success: false, error: err.message || 'Errore imprevisto.' }
  }
}

export async function importTeamRoster(
  teamId: string,
  rows: RosterCsvRow[]
): Promise<TeamRosterImportResult> {
  const admin = await requireAdmin()
  if (!admin.ok) return { success: false, error: admin.error }

  try {
    if (!teamId.trim()) throw new Error('Seleziona la squadra della lega.')
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new Error('Il CSV non contiene giocatori da importare.')
    }

    const validatedRows: RosterCsvRow[] = rows.map((row, index) => {
      if (
        !row ||
        typeof row.name !== 'string' ||
        typeof row.team !== 'string' ||
        typeof row.role !== 'string'
      ) {
        throw new Error(`Riga ${index + 2}: dati del giocatore non validi.`)
      }

      const name = row.name.trim()
      const team = row.team.trim()
      const role = row.role.trim().toUpperCase()
      const price = Number(row.price)

      if (
        !name ||
        !team ||
        !['P', 'D', 'C', 'A'].includes(role) ||
        !Number.isSafeInteger(price) ||
        price < 0
      ) {
        throw new Error(`Riga ${index + 2}: nome, squadra, ruolo o costo non validi.`)
      }

      return { name, team, role: role as RosterCsvRow['role'], price }
    })

    const [
      { data: selectedTeam, error: selectedTeamError },
      { data: settings, error: settingsError },
      { data: players, error: playersError },
      { data: realTeams, error: realTeamsError },
    ] = await Promise.all([
      supabaseAdmin
        .from('league_teams')
        .select('id, name')
        .eq('id', teamId)
        .maybeSingle(),
      supabaseAdmin
        .from('league_settings')
        .select('initial_budget')
        .maybeSingle(),
      supabaseAdmin
        .from('players')
        .select('id, name, team, role'),
      supabaseAdmin
        .from('teams')
        .select('name, alias'),
    ])

    if (selectedTeamError) throw selectedTeamError
    if (!selectedTeam) throw new Error('La squadra selezionata non esiste.')
    if (settingsError) throw settingsError
    if (!settings || !Number.isSafeInteger(settings.initial_budget)) {
      throw new Error('Impossibile recuperare il budget iniziale della lega.')
    }
    if (playersError) throw playersError
    if (realTeamsError) throw realTeamsError

    const normalize = (value: string) =>
      value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')

    const normalizeRole = (value: string) => {
      const role = normalize(value)
      const roleCodes: Record<string, string> = {
        portiere: 'P',
        difensore: 'D',
        centrocampista: 'C',
        attaccante: 'A',
      }
      return roleCodes[role] || role.toUpperCase()
    }

    const teamAliases = new Map<string, string>()
    for (const team of realTeams || []) {
      const canonical = normalize(team.alias || team.name)
      teamAliases.set(normalize(team.name), canonical)
      if (team.alias) teamAliases.set(normalize(team.alias), canonical)
    }

    const normalizeTeam = (team: string) =>
      teamAliases.get(normalize(team)) || normalize(team)

    const playersByName = new Map<string, typeof players>()
    for (const player of players || []) {
      const key = normalize(player.name)
      playersByName.set(key, [...(playersByName.get(key) || []), player])
    }

    const allPlayers = players || []
    const importedPlayers = validatedRows.map((row, index) => {
      const exactNameMatches = playersByName.get(normalize(row.name)) || []
      const abbreviatedName = exactNameMatches.length === 0
        ? /^(.+?)\s+[a-z]\.?$/i.exec(row.name)
        : null
      const nameMatches = exactNameMatches.length > 0
        ? exactNameMatches
        : abbreviatedName
          ? allPlayers.filter((player) =>
              normalize(player.name).includes(normalize(abbreviatedName[1]))
            )
          : []

      if (nameMatches.length === 0) {
        throw new Error(`Riga ${index + 2}: giocatore "${row.name}" non trovato nel listone.`)
      }

      const roleMatches = nameMatches.filter(
        (player) => normalizeRole(player.role) === row.role
      )
      if (roleMatches.length === 0) {
        throw new Error(`Riga ${index + 2}: ruolo non corrispondente per "${row.name}".`)
      }

      const teamMatches = roleMatches.filter(
        (player) => normalizeTeam(player.team) === normalizeTeam(row.team)
      )
      const candidates = teamMatches.length > 0 ? teamMatches : roleMatches

      if (abbreviatedName && teamMatches.length === 0) {
        throw new Error(
          `Riga ${index + 2}: impossibile identificare "${row.name}" nella squadra "${row.team}".`
        )
      }

      if (candidates.length > 1) {
        throw new Error(
          `Riga ${index + 2}: "${row.name}" è ambiguo. Verifica nome, squadra e ruolo.`
        )
      }

      const player = candidates[0]
      return {
        player_id: player.id,
        player_name: player.name,
        role: player.role,
        price: row.price,
      }
    })

    const importedPlayerIds = importedPlayers.map((player) => player.player_id)
    if (new Set(importedPlayerIds).size !== importedPlayerIds.length) {
      throw new Error('Il CSV contiene lo stesso giocatore più di una volta.')
    }

    const totalCost = importedPlayers.reduce((total, player) => total + player.price, 0)
    const remainingBudget = settings.initial_budget - totalCost
    if (remainingBudget < 0) {
      throw new Error(
        `Il costo totale della rosa (${totalCost} FM) supera il budget iniziale (${settings.initial_budget} FM).`
      )
    }

    const { data: currentAssignments, error: assignmentsError } = await supabaseAdmin
      .from('league_team_players')
      .select('player_id, team_id')
      .in('player_id', importedPlayerIds)

    if (assignmentsError) throw assignmentsError

    const playerAssignedElsewhere = currentAssignments?.find(
      (assignment) => assignment.team_id !== teamId
    )
    if (playerAssignedElsewhere) {
      const conflictingPlayer = importedPlayers.find(
        (player) => player.player_id === playerAssignedElsewhere.player_id
      )
      throw new Error(
        `"${conflictingPlayer?.player_name || 'Un giocatore'}" è già assegnato a un’altra squadra della lega.`
      )
    }

    const { error: importError } = await supabaseAdmin.rpc(
      'replace_league_team_roster',
      {
        p_team_id: teamId,
        p_players: importedPlayers,
        p_remaining_budget: remainingBudget,
      }
    )

    if (importError) throw importError

    revalidatePath('/admin/gestione-rose')
    revalidatePath('/rosa')

    return {
      success: true,
      inserted: importedPlayers.length,
      totalCost,
      remainingBudget,
    }
  } catch (error) {
    console.error('Errore durante l’importazione della rosa:', error)
    if (error !== null && typeof error === 'object' && 'message' in error) {
      const message =
        typeof error.message === 'string' ? error.message : ''
      const details =
        'details' in error && typeof error.details === 'string'
          ? error.details
          : ''
      const hint =
        'hint' in error && typeof error.hint === 'string'
          ? error.hint
          : ''
      const errorText = [message, details, hint && `Suggerimento: ${hint}`]
        .filter(Boolean)
        .join(' ')

      if (errorText) return { success: false, error: errorText }
    }

    return {
      success: false,
      error: error instanceof Error ? error.message : 'Errore imprevisto durante l’importazione.',
    }
  }
}

// 1. Recupera la lista di tutti gli utenti dal DB
export async function getUsers(): Promise<UserProfile[]> {
  const admin = await requireAdmin()
  if (!admin.ok) return []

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

// 2. Crea un nuovo utente senza invio di email
export async function createDirectUser(params: {
  username: string
  password: string
  role: 'admin' | 'user'
}) {
  const admin = await requireAdmin()
  if (!admin.ok) return { success: false, error: admin.error }

  const { username, password, role } = params
  const internalEmail = `${username.toLowerCase().trim()}@fanta.local`

  // Crea l'utente su Supabase Auth
  const { data, error: authError } = await supabaseAdmin.auth.admin.createUser({
    email: internalEmail,
    password,
    email_confirm: true,
    user_metadata: { username }
  })

  if (authError) {
    if (authError.message.includes('already registered')) {
      return { success: false, error: 'Questo Username è già in uso!' }
    }
    return { success: false, error: authError.message }
  }

  // Aggiorna lo username e il ruolo nella tabella profiles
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

// 3. Elimina un utente sia da Auth che dalla tabella profiles
export async function deleteUserByAdmin(userId: string) {
  const admin = await requireAdmin()
  if (!admin.ok) return { success: false, error: admin.error }

  if (userId === admin.userId) {
    return { success: false, error: 'Non puoi eliminare il tuo stesso account.' }
  }

  const { error } = await supabaseAdmin.auth.admin.deleteUser(userId)

  if (error) {
    return { success: false, error: error.message }
  }

  return { success: true }
}