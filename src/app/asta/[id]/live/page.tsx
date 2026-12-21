'use client'

import { useEffect, useState, useRef } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { supabase } from '../../../../lib/supabaseClient'
import { terminateAuction } from '../../../actions/auctions'
import {
    Gavel,
    Users,
    X,
    Loader2,
    Trophy,
    Wallet,
    Star,
    LogOut,
    ChevronDown,
    Search,
    Filter
} from 'lucide-react'

const ROLE_LIMITS: Record<string, number> = {
    P: 3,
    D: 8,
    C: 8,
    A: 6
}

const ROLE_ORDER: string[] = ['P', 'D', 'C', 'A']

const ROLE_NAMES: Record<string, string> = {
    P: 'Portiere',
    D: 'Difensore',
    C: 'Centrocampista',
    A: 'Attaccante'
}

const ROLE_COLUMN_MAP: Record<string, string> = {
    P: 'p_val',
    D: 'd_val',
    C: 'c_val',
    A: 'a_val'
}

// Minimum time between two consecutive bids on the same nomination
const BID_COOLDOWN_MS = 3000

type BidRow = {
    id: number
    team_id: string
    amount: number
    created_at: string
}

type WithdrawalRow = {
    id: number
    team_id: string
    created_at: string
    teamName?: string
}

export default function LiveAuctionPage() {
    const { id } = useParams()
    const router = useRouter()

    const [gkSlotOffer, setGkSlotOffer] = useState<{
        realTeam: string
        freeSlots: number
        players: any[]
    } | null>(null)
    const [isBuyingExtraGK, setIsBuyingExtraGK] = useState(false)
    const [myRoleCounts, setMyRoleCounts] = useState<Record<string, number>>({ P: 0, D: 0, C: 0, A: 0 })
    const [loading, setLoading] = useState(true)
    const [isAdmin, setIsAdmin] = useState(false)

    const [auction, setAuction] = useState<any>(null)
    const [currentNomination, setCurrentNomination] = useState<any>(null)

    const [teamsData, setTeamsData] = useState<any[]>([])
    const [realTeamsData, setRealTeamsData] = useState<any[]>([])

    const [isAuctionEnded, setIsAuctionEnded] = useState(false);
    const [auctionStats, setAuctionStats] = useState<any>(null);
    const [isLoadingAuctionStats, setIsLoadingAuctionStats] = useState(false);

    // ============================================================
    // ROSE SQUADRE (accordion "a scomparsa" nella card Partecipanti)
    // ============================================================
    const [expandedTeamId, setExpandedTeamId] = useState<string | null>(null)
    const [teamRosters, setTeamRosters] = useState<Record<string, any[]>>({})
    const [loadingRosterTeamId, setLoadingRosterTeamId] = useState<string | null>(null)

    const [myTeamId, setMyTeamId] = useState<string | null>(null)
    const myTeamIdRef = useRef<string | null>(null)
    const [myBudget, setMyBudget] = useState<number>(0)

    const [myRoleBudget, setMyRoleBudget] =
        useState<number | null>(null)
    const [myRoleSpent, setMyRoleSpent] = useState<number>(0)

    const [currentBid, setCurrentBid] = useState<number>(0)
    const [highestTeamId, setHighestTeamId] =
        useState<string | null>(null)

    const [currentTurnTeamId, setCurrentTurnTeamId] =
        useState<string | null>(null)

    const [requiredRole, setRequiredRole] = useState<string>('P')

    const [bids, setBids] = useState<BidRow[]>([])

    const [withdrawnTeamIds, setWithdrawnTeamIds] =
        useState<Set<string>>(new Set())

    const [withdrawalMessages, setWithdrawalMessages] =
        useState<WithdrawalRow[]>([])

    const [isNominateModalOpen, setIsNominateModalOpen] =
        useState(false)

    const [searchQuery, setSearchQuery] = useState('')
    const [selectedTeamFilter, setSelectedTeamFilter] =
        useState('')
    const [onlyTargets, setOnlyTargets] = useState(false)

    const [targetPlayerIds, setTargetPlayerIds] =
        useState<Set<number>>(new Set())
    const [targetReplacementNames, setTargetReplacementNames] =
        useState<Record<number, string>>({})

    const [availablePlayers, setAvailablePlayers] =
        useState<any[]>([])

    const [availableTeamsList, setAvailableTeamsList] =
        useState<string[]>([])

    const [customBidValue, setCustomBidValue] = useState('')
    const [basePriceValue, setBasePriceValue] = useState('1')

    const [isSubmitting, setIsSubmitting] = useState(false)
    const [isWithdrawing, setIsWithdrawing] = useState(false)

    const [isRoleBudgetWarningOpen, setIsRoleBudgetWarningOpen] =
        useState(false)

    const [pendingBidAmount, setPendingBidAmount] =
        useState<number | null>(null)

    const [pendingRoleBudgetExceeded, setPendingRoleBudgetExceeded] =
        useState(0)

    const [isClosingAuction, setIsClosingAuction] =
        useState(false)

    const [isTerminatingAuction, setIsTerminatingAuction] = useState(false)

    const handleTerminateAuction = async () => {
        if (isTerminatingAuction) return

        const confirmed = window.confirm(
            'Vuoi davvero terminare questa asta?\n\nTutti i progressi andranno persi: offerte, giocatori assegnati e transazioni verranno eliminati e i crediti spesi restituiti. Tutti i partecipanti verranno riportati alla dashboard. L’operazione non è reversibile.'
        )
        if (!confirmed) return

        setIsTerminatingAuction(true)
        try {
            const result = await terminateAuction(String(id))

            if (!result.success) {
                alert(result.error || 'Impossibile terminare l’asta. Riprova.')
                return
            }

            await auctionChannelRef.current?.send({
                type: 'broadcast',
                event: 'auction_terminated',
                payload: {}
            })

            router.push('/')
        } catch (err) {
            console.error('Errore terminazione asta:', err)
            alert('Impossibile terminare l’asta. Riprova.')
        } finally {
            setIsTerminatingAuction(false)
        }
    }

    const [isCongratulationModalOpen, setIsCongratulationModalOpen] =
        useState(false)

    const [congratulatedPlayer, setCongratulatedPlayer] =
        useState<any>(null)

    const auctionChannelRef = useRef<any>(null)
    const finalizingRef = useRef(false)
    const initSequenceRef = useRef(0)
    const isPlacingBidRef = useRef(false)
    const [assignedOwners, setAssignedOwners] = useState<Record<string, string>>({})

    // Demo auctions use separate tables and a virtual budget: real rosters and budgets are never touched
    const isDemoRef = useRef(false)
    const isDemo = !!auction?.is_demo
    const rosterTable = () => (isDemoRef.current ? 'demo_team_players' : 'league_team_players')
    const transactionsTable = () =>
        isDemoRef.current ? 'demo_auction_transactions' : 'auction_transactions'

    const withDemoBudgets = async <T extends { id: string; budget?: number | null }>(
        teams: T[]
    ): Promise<T[]> => {
        if (!isDemoRef.current || teams.length === 0) return teams

        const { data } = await supabase
            .from('demo_team_players')
            .select('team_id, price')
            .eq('auction_id', id)

        const spentByTeam: Record<string, number> = {}
        ; (data || []).forEach((row: any) => {
            spentByTeam[row.team_id] = (spentByTeam[row.team_id] || 0) + (row.price || 0)
        })

        return teams.map((team) => ({
            ...team,
            budget: Math.max(0, (team.budget || 0) - (spentByTeam[team.id] || 0))
        }))
    }
    const lastSeenBidRef = useRef<{ nominationId: number | null; bidId: number | null }>({
        nominationId: null,
        bidId: null
    })

    const [isPlacingBid, setIsPlacingBid] = useState(false)
    const [cooldownEndsAt, setCooldownEndsAt] = useState(0)
    const [cooldownNow, setCooldownNow] = useState(() => Date.now())
    const cooldownRemainingMs = Math.max(0, cooldownEndsAt - cooldownNow)
    const isBidCoolingDown = cooldownRemainingMs > 0
    const cooldownSeconds = Math.ceil(cooldownRemainingMs / 1000)

    // Start the cooldown whenever a new bid shows up (own or from other teams)
    useEffect(() => {
        const nominationId: number | null = currentNomination?.id ?? null
        const lastBid = bids.length > 0 ? bids[bids.length - 1] : null
        const seen = lastSeenBidRef.current

        if (seen.nominationId !== nominationId) {
            lastSeenBidRef.current = { nominationId, bidId: lastBid?.id ?? null }
            setCooldownEndsAt(0)
            if (lastBid) {
                // Joining mid-auction: only wait for what is left of the last bid's cooldown
                const age = Date.now() - new Date(lastBid.created_at).getTime()
                const remaining = Math.min(BID_COOLDOWN_MS, Math.max(0, BID_COOLDOWN_MS - age))
                if (remaining > 0) {
                    setCooldownNow(Date.now())
                    setCooldownEndsAt(Date.now() + remaining)
                }
            }
            return
        }

        if (lastBid && lastBid.id !== seen.bidId) {
            lastSeenBidRef.current = { nominationId, bidId: lastBid.id }
            setCooldownNow(Date.now())
            setCooldownEndsAt(Date.now() + BID_COOLDOWN_MS)
        }
    }, [bids, currentNomination?.id])

    useEffect(() => {
        if (cooldownEndsAt <= Date.now()) return
        const timer = setInterval(() => {
            const now = Date.now()
            setCooldownNow(now)
            if (now >= cooldownEndsAt) clearInterval(timer)
        }, 250)
        return () => clearInterval(timer)
    }, [cooldownEndsAt])

    const getRealTeamData = (playerTeam: string) => {
        if (!playerTeam) return null
        const normalized = playerTeam.trim().toLowerCase()
        return realTeamsData.find(
            (t) => t.alias?.trim().toLowerCase() === normalized
        )
    }

    // Real auctions exclude players owned by any team (also from previous auctions or manual assignments);
    // demo auctions only exclude players already bought within the demo itself
    const fetchAssignedPlayerIds = async (): Promise<Map<number | string, string>> => {
        let query = supabase.from(rosterTable()).select('player_id, team_id')
        if (isDemoRef.current) query = query.eq('auction_id', id)

        const { data, error } = await query
        if (error) throw error

        const ownerByPlayer = new Map<number | string, string>()
        ; (data || []).forEach((row: any) => {
            if (row.player_id) ownerByPlayer.set(row.player_id, row.team_id)
        })
        return ownerByPlayer
    }

    const checkGkSlotOffer = async (player: any) => {
        if (!myTeamId || !player?.realTeam) return

        const { data: myRosterRows, error: myRosterError } = await supabase
            .from(rosterTable())
            .select('player_id, role')
            .eq('auction_id', id)
            .eq('team_id', myTeamId)

        if (myRosterError) {
            console.error('Errore conteggio portieri rosa:', myRosterError)
            return
        }

        const currentGK = (myRosterRows || []).filter(
            (r: any) => r.role === 'P'
        ).length

        const maxGK = ROLE_LIMITS.P
        const freeSlots = maxGK - currentGK

        if (freeSlots <= 0) return

        let assignedPlayerIds: Map<number | string, string>
        try {
            assignedPlayerIds = await fetchAssignedPlayerIds()
        } catch (allAssignedError) {
            console.error('Errore recupero giocatori assegnati:', allAssignedError)
            return
        }

        const { data: teamGKs, error: teamGKsError } = await supabase
            .from('players')
            .select('id, name, team, role')
            .eq('role', 'P')
            .eq('team', player.realTeam)
            .eq('is_out', false)

        if (teamGKsError) {
            console.error('Errore recupero portieri squadra reale:', teamGKsError)
            return
        }

        const otherGKAvailable = (teamGKs || []).filter(
            (p: any) => !assignedPlayerIds.has(p.id)
        )

        if (!otherGKAvailable.length) return

        setGkSlotOffer({
            realTeam: player.realTeam,
            freeSlots,
            players: otherGKAvailable
        })
    }

    const checkAndAdvanceRoleIfComplete = async (completedRole: string) => {
        const { data: roleRows, error: roleRowsError } = await supabase
            .from(rosterTable())
            .select('team_id')
            .eq('auction_id', id)
            .eq('role', completedRole)

        if (roleRowsError) {
            console.error(
                'Errore conteggio ruoli per avanzamento turno:',
                roleRowsError
            )
            return
        }

        const roleCountByTeam: Record<string, number> = {}
        ; (roleRows || []).forEach((row: any) => {
            roleCountByTeam[row.team_id] =
                (roleCountByTeam[row.team_id] || 0) + 1
        })

        const roleLimit = ROLE_LIMITS[completedRole] || 0

        const allTeamsRoleComplete =
            teamsData.length > 0 &&
            teamsData.every(
                (team) =>
                    (roleCountByTeam[team.id] || 0) >= roleLimit
            )

        if (!allTeamsRoleComplete) return

        const currentRoleIndex = ROLE_ORDER.indexOf(completedRole)
        const upcomingRole = ROLE_ORDER[currentRoleIndex + 1]

        let nextTurnTeamId: string | null = null
        let nextRequiredRole: string = requiredRole

        if (upcomingRole) {
            nextRequiredRole = upcomingRole
            nextTurnTeamId = teamsData[0]?.id || null
        } else {
            await fetchAuctionStats()

            await supabase
                .from('auctions')
                .update({ status: 'conclusa' })
                .eq('id', id)

            setIsAuctionEnded(true)
            return
        }

        const { error: turnError } = await supabase
            .from('auctions')
            .update({
                current_turn_team_id: nextTurnTeamId,
                required_role: nextRequiredRole
            })
            .eq('id', id)

        if (turnError) {
            console.error('Errore aggiornamento turno:', turnError)
            return
        }

        setCurrentTurnTeamId(nextTurnTeamId)
        setRequiredRole(nextRequiredRole)
        setAuction((prev: any) =>
            prev
                ? {
                    ...prev,
                    current_turn_team_id: nextTurnTeamId,
                    required_role: nextRequiredRole
                }
                : prev
        )
    }

    const buyExtraGK = async (player: any) => {
        if (!myTeamId || !gkSlotOffer) return

        setIsBuyingExtraGK(true)

        try {
            const { error: txError } = await supabase
                .from(transactionsTable())
                .insert({
                    auction_id: id,
                    team_id: myTeamId,
                    player_id: player.id,
                    player_name: player.name,
                    role: 'P',
                    price: 1
                })

            if (txError) throw txError

            const { error: insertError } = await supabase
                .from(rosterTable())
                .insert({
                    auction_id: id,
                    team_id: myTeamId,
                    player_id: player.id,
                    player_name: player.name,
                    role: 'P',
                    price: 1
                })

            if (insertError) throw insertError

            const targetTeam = teamsData.find((t) => t.id === myTeamId)

            if (targetTeam && !isDemoRef.current) {
                const newBudget = Math.max(
                    0,
                    (targetTeam.budget || 0) - 1
                )

                const { error: budgetError } = await supabase
                    .from('league_teams')
                    .update({ budget: newBudget })
                    .eq('id', myTeamId)

                if (budgetError) {
                    console.error('Errore aggiornamento budget:', budgetError)
                }
            }

            await fetchMyRoleCounts(myTeamId)
            await checkAndAdvanceRoleIfComplete('P')

            setGkSlotOffer((prev) => {
                if (!prev) return prev

                const remainingPlayers = prev.players.filter(
                    (p: any) => p.id !== player.id
                )

                const newFreeSlots = prev.freeSlots - 1

                if (newFreeSlots <= 0 || remainingPlayers.length === 0) {
                    return null
                }

                return {
                    ...prev,
                    freeSlots: newFreeSlots,
                    players: remainingPlayers
                }
            })
        } catch (err) {
            console.error('Errore acquisto portiere extra:', err)
        } finally {
            setIsBuyingExtraGK(false)
        }
    }

    const handlePassTurn = async (options?: { silent?: boolean }) => {
        try {
            const teamIdBeingPassed = currentTurnTeamId
            const nextTurnTeamId = getNextTurnTeamId(currentTurnTeamId, teamsData)
            const { error } = await supabase
                .from('auctions')
                .update({ current_turn_team_id: nextTurnTeamId })
                .eq('id', id)
                // Passa il turno solo se è ancora il turno che ci aspettiamo:
                // evita che due client (es. due tab, o auto-pass + click manuale)
                // facciano avanzare il turno due volte per errore.
                .eq('current_turn_team_id', teamIdBeingPassed);

            if (error) throw error;
        } catch (err) {
            console.error("Errore durante il passaggio del turno:", err);
            if (!options?.silent) {
                alert("Impossibile passare il turno. Riprova.");
            }
        }
    };

    const fetchParticipantsAndTeams = async () => {
        const { data: participants, error } = await supabase
            .from('auction_participants')
            .select('team_id')
            .eq('auction_id', id)
            .eq('is_online', true)

        if (error) {
            console.error('Errore partecipanti:', error)
            return []
        }

        const teamIds =
            participants
                ?.map((p: any) => p.team_id)
                .filter(Boolean) || []

        if (teamIds.length === 0) {
            setTeamsData([])
            return []
        }

        const { data: teams, error: teamsError } =
            await supabase
                .from('league_teams')
                .select('id, name, budget, user_id')
                .in('id', teamIds)

        if (teamsError) {
            console.error('Errore squadre:', teamsError)
            return []
        }

        const baseTeams =
            teamIds
                .map((teamId: string) =>
                    (teams || []).find(
                        (team: any) =>
                            team.id === teamId
                    )
                )
                .filter(Boolean)

        const orderedTeams = await withDemoBudgets(baseTeams as any[])

        setTeamsData(orderedTeams)
        return orderedTeams
    }

    const getNextTurnTeamId = (
        currentTeamId: string | null,
        teams: any[]
    ): string | null => {
        if (!teams || teams.length === 0) return null
        if (!currentTeamId) return teams[0]?.id || null

        const currentIndex = teams.findIndex((team) => team.id === currentTeamId)
        if (currentIndex === -1) return teams[0]?.id || null

        const nextIndex = (currentIndex + 1) % teams.length
        return teams[nextIndex]?.id || null
    }

    const refreshMyTeamData = async (teamId: string | null = myTeamId) => {
        if (!teamId) return

        const { data, error } = await supabase
            .from('league_teams')
            .select('id, name, budget')
            .eq('id', teamId)
            .maybeSingle()

        if (error) {
            console.error('Errore aggiornamento squadra:', error)
            return
        }

        if (data) {
            const [adjusted] = await withDemoBudgets([data])
            setMyBudget(adjusted.budget || 0)
            setTeamsData((prev) =>
                prev.map((team) =>
                    team.id === data.id
                        ? { ...team, budget: adjusted.budget }
                        : team
                )
            )
        }
    }

    const fetchRoleBudgetInfo = async (teamId: string, role: string) => {
        if (!teamId || !role) {
            setMyRoleBudget(null)
            setMyRoleSpent(0)
            return
        }

        const colName = ROLE_COLUMN_MAP[role]
        if (!colName) {
            setMyRoleBudget(null)
            setMyRoleSpent(0)
            return
        }

        const { data: leagueSettings } = await supabase
            .from('league_settings')
            .select('initial_budget')
            .single()

        const maxBudgetTotal = leagueSettings?.initial_budget || 500
        const { data: sessionData } = await supabase.auth.getSession()
        const userId = sessionData?.session?.user?.id

        if (!userId) return

        const { data: roleBudgetRow } = await supabase
            .from('user_role_budgets')
            .select('*')
            .eq('user_id', userId)
            .maybeSingle()

        if (roleBudgetRow && roleBudgetRow[colName] !== undefined && roleBudgetRow[colName] !== null) {
            const rawVal = roleBudgetRow[colName]
            const mode = roleBudgetRow.mode || 'percentage'

            const calculatedBudget =
                mode === 'percentage'
                    ? Math.round((maxBudgetTotal * rawVal) / 100)
                    : rawVal

            if (calculatedBudget > 0) {
                setMyRoleBudget(calculatedBudget)
            } else {
                setMyRoleBudget(null)
            }

            const { data: spentData } = await supabase
                .from(rosterTable())
                .select('price')
                .eq('auction_id', id)
                .eq('team_id', teamId)
                .eq('role', role)

            const totalSpent =
                spentData?.reduce((acc, curr) => acc + (curr.price || 0), 0) || 0

            setMyRoleSpent(totalSpent)
        } else {
            setMyRoleBudget(null)
            setMyRoleSpent(0)
        }
    }

    const fetchMyRoleCounts = async (teamId: string) => {
        if (!teamId) return

        const { data, error } = await supabase
            .from(rosterTable())
            .select('role')
            .eq('auction_id', id)
            .eq('team_id', teamId)

        if (error) {
            console.error('Errore conteggio ruoli rosa:', error)
            return
        }

        const counts: Record<string, number> = { P: 0, D: 0, C: 0, A: 0 }
        data?.forEach((item: any) => {
            if (item.role && counts[item.role] !== undefined) {
                counts[item.role]++
            }
        })

        setMyRoleCounts(counts)
    }

    const toggleTeamRoster = async (teamId: string) => {
        if (expandedTeamId === teamId) {
            setExpandedTeamId(null)
            return
        }

        setExpandedTeamId(teamId)
        if (teamRosters[teamId]) return

        setLoadingRosterTeamId(teamId)
        const { data, error } = await supabase
            .from(rosterTable())
            .select('player_id, player_name, role, price')
            .eq('auction_id', id)
            .eq('team_id', teamId)
            .order('role', { ascending: true })

        setLoadingRosterTeamId(null)

        if (error) {
            console.error('Errore caricamento rosa squadra:', error)
            return
        }

        setTeamRosters((prev) => ({
            ...prev,
            [teamId]: data || []
        }))
    }

    const loadUserTargets = async () => {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
        if (sessionError) {
            console.error('Errore recupero sessione per gli obiettivi:', sessionError)
            return
        }

        const userId = sessionData.session?.user.id
        if (!userId) {
            setTargetPlayerIds(new Set())
            setTargetReplacementNames({})
            return
        }

        const { data: targetsData, error: targetsError } = await supabase
            .from('user_targets')
            .select('player_id, replacement_player_id')
            .eq('user_id', userId)

        if (targetsError) {
            console.error('Errore caricamento obiettivi:', targetsError)
            return
        }

        const targets = targetsData || []
        setTargetPlayerIds(new Set(targets.map((target) => target.player_id)))

        const replacementIds = Array.from(
            new Set(
                targets
                    .map((target) => target.replacement_player_id)
                    .filter((playerId): playerId is number => playerId !== null)
            )
        )

        if (replacementIds.length === 0) {
            setTargetReplacementNames({})
            return
        }

        const { data: replacementPlayers, error: replacementPlayersError } = await supabase
            .from('players')
            .select('id, name')
            .in('id', replacementIds)

        if (replacementPlayersError) {
            console.error('Errore caricamento giocatori da sostituire:', replacementPlayersError)
            setTargetReplacementNames({})
            return
        }

        const replacementNamesById = new Map(
            (replacementPlayers || []).map((player) => [player.id, player.name])
        )

        setTargetReplacementNames(
            targets.reduce<Record<number, string>>((names, target) => {
                const replacementName = target.replacement_player_id
                    ? replacementNamesById.get(target.replacement_player_id)
                    : undefined

                if (replacementName) {
                    names[target.player_id] = replacementName
                }

                return names
            }, {})
        )
    }

    const fetchBids = async (nominationId: number) => {
        const { data, error } = await supabase
            .from('auction_bids')
            .select('id, team_id, amount, created_at')
            .eq('nomination_id', nominationId)
            .order('created_at', { ascending: true })

        if (error) {
            console.error('Errore caricamento offerte:', error)
            return
        }

        setBids(data || [])
    }

    const fetchWithdrawals = async (nominationId: number) => {
        const { data, error } = await supabase
            .from('auction_withdrawals')
            .select('id, team_id, created_at')
            .eq('nomination_id', nominationId)
            .order('created_at', { ascending: true })

        if (error) {
            console.error('Errore caricamento ritiri:', error)
            return
        }

        const rows = (data || []) as WithdrawalRow[]
        const teamIds = rows.map((row) => row.team_id)
        let teamNames: Record<string, string> = {}

        if (teamIds.length > 0) {
            const { data: teams } = await supabase
                .from('league_teams')
                .select('id, name')
                .in('id', teamIds)

            teams?.forEach((team: any) => {
                teamNames[team.id] = team.name
            })
        }

        const enrichedRows = rows.map((row) => ({
            ...row,
            teamName:
                teamNames[row.team_id] ||
                teamsData.find((team) => team.id === row.team_id)?.name ||
                'Squadra'
        }))

        setWithdrawnTeamIds(new Set(teamIds))
        setWithdrawalMessages(enrichedRows)
    }

    const fetchCurrentNomination = async () => {
        const { data: nomination, error } = await supabase
            .from('auction_nominations')
            .select('*, players(*)')
            .eq('auction_id', id)
            .eq('status', 'in_corso')
            .maybeSingle()

        if (error) {
            console.error('Errore nomination:', error)
            return
        }

        setCurrentNomination(nomination)

        if (!nomination) {
            setCurrentBid(0)
            setHighestTeamId(null)
            setBids([])
            setWithdrawnTeamIds(new Set())
            setWithdrawalMessages([])
            return
        }

        const initialBid = nomination.current_bid ?? nomination.base_price ?? 1
        setCurrentBid(initialBid)
        setHighestTeamId(nomination.highest_bidder_team_id || null)

        await Promise.all([
            fetchBids(nomination.id),
            fetchWithdrawals(nomination.id)
        ])
    }

    const getBestActiveBid = (bidRows: BidRow[], withdrawnIds: Set<string>) => {
        const bestByTeam = new Map<string, number>()

        for (const bid of bidRows) {
            if (withdrawnIds.has(bid.team_id)) continue
            const previous = bestByTeam.get(bid.team_id) || 0
            if (bid.amount > previous) {
                bestByTeam.set(bid.team_id, bid.amount)
            }
        }

        let winningTeamId: string | null = null
        let winningAmount = 0

        for (const [teamId, amount] of bestByTeam.entries()) {
            if (amount > winningAmount) {
                winningTeamId = teamId
                winningAmount = amount
            }
        }

        return { teamId: winningTeamId, amount: winningAmount }
    }

    const showAuctionResult = async (nomination: any) => {
        if (!nomination) return

        const currentTeamId = myTeamIdRef.current
        const playerData = nomination.players
        const winningTeamId = nomination.highest_bidder_team_id
        const winningAmount = nomination.current_bid ?? nomination.base_price ?? 1

        if (!winningTeamId) return

        let winningTeamName = teamsData.find((team) => team.id === winningTeamId)?.name

        if (!winningTeamName) {
            const { data: team } = await supabase
                .from('league_teams')
                .select('id, name')
                .eq('id', winningTeamId)
                .maybeSingle()

            winningTeamName = team?.name || 'Squadra'
        }

        setCongratulatedPlayer({
            playerId: nomination.player_id,
            name: playerData?.name || 'Giocatore',
            role: playerData?.role || '',
            price: winningAmount,
            teamName: winningTeamName,
            isMyTeam: winningTeamId === currentTeamId,
            realTeam: playerData?.team,
            winningTeamId: winningTeamId
        })

        setIsCongratulationModalOpen(true)

        if (winningTeamId === currentTeamId) {
            await refreshMyTeamData(currentTeamId)
            if (playerData?.role) {
                await fetchRoleBudgetInfo(currentTeamId!, playerData.role)
            }
            await fetchMyRoleCounts(currentTeamId!)
        }
    }

    const fetchAuctionStats = async () => {
        setIsLoadingAuctionStats(true)
        try {
            const { data: transactions, error: txError } = await supabase
                .from(transactionsTable())
                .select('team_id, player_id, player_name, role, price')
                .eq('auction_id', id)

            if (txError) {
                console.error('Errore recupero transazioni asta:', txError)
                return
            }

            const { data: participants, error: partError } = await supabase
                .from('auction_participants')
                .select('team_id')
                .eq('auction_id', id)

            if (partError) {
                console.error('Errore recupero partecipanti asta:', partError)
                return
            }

            const teamIds = Array.from(
                new Set((participants || []).map((p: any) => p.team_id).filter(Boolean))
            )

            const { data: teams, error: teamsError } = await supabase
                .from('league_teams')
                .select('id, name, budget')
                .in('id', teamIds.length > 0 ? teamIds : ['__none__'])

            if (teamsError) {
                console.error('Errore recupero squadre asta:', teamsError)
                return
            }

            const rows = transactions || []
            const teamNameById: Record<string, string> = {}
            const teamBudgetById: Record<string, number> = {}

            ; (await withDemoBudgets(teams || [])).forEach((t: any) => {
                teamNameById[t.id] = t.name
                teamBudgetById[t.id] = t.budget || 0
            })

            const pickLabel = (tx: any) => ({
                playerName: tx.player_name,
                role: tx.role,
                price: tx.price,
                teamId: tx.team_id,
                teamName: teamNameById[tx.team_id] || 'Squadra'
            })

            const topPickOverall = rows.reduce(
                (best: any, tx: any) => (!best || tx.price > best.price ? tx : best),
                null
            )

            const spentByTeam: Record<string, number> = {}
            rows.forEach((tx: any) => {
                spentByTeam[tx.team_id] = (spentByTeam[tx.team_id] || 0) + (tx.price || 0)
            })

            const spendingEntries = teamIds.map((tid) => ({
                teamId: tid,
                teamName: teamNameById[tid] || 'Squadra',
                spent: spentByTeam[tid] || 0
            }))

            const topSpender = spendingEntries.reduce(
                (best: any, t) => (!best || t.spent > best.spent ? t : best),
                null
            )

            const lowestSpender = spendingEntries.reduce(
                (best: any, t) => (!best || t.spent < best.spent ? t : best),
                null
            )

            const residualBudgets = teamIds
                .map((tid) => ({
                    teamId: tid,
                    teamName: teamNameById[tid] || 'Squadra',
                    budget: teamBudgetById[tid] ?? 0
                }))
                .sort((a, b) => b.budget - a.budget)

            const topPickByRole: Record<string, any> = {}
            ROLE_ORDER.forEach((role) => {
                const picksForRole = rows.filter((tx: any) => tx.role === role)
                const best = picksForRole.reduce(
                    (acc: any, tx: any) => (!acc || tx.price > acc.price ? tx : acc),
                    null
                )
                if (best) topPickByRole[role] = pickLabel(best)
            })

            const topPickByTeam: Record<string, any> = {}
            teamIds.forEach((tid) => {
                const picksForTeam = rows.filter((tx: any) => tx.team_id === tid)
                const best = picksForTeam.reduce(
                    (acc: any, tx: any) => (!acc || tx.price > acc.price ? tx : acc),
                    null
                )
                if (best) topPickByTeam[tid] = pickLabel(best)
            })

            setAuctionStats({
                topPickOverall: topPickOverall ? pickLabel(topPickOverall) : null,
                topSpender,
                lowestSpender,
                residualBudgets,
                topPickByRole,
                topPickByTeam
            })
        } catch (err) {
            console.error('Errore calcolo statistiche asta:', err)
        } finally {
            setIsLoadingAuctionStats(false)
        }
    }

    const finalizeAuctionItem = async () => {
        if (finalizingRef.current) return
        finalizingRef.current = true

        try {
            const { data: freshNomination, error } = await supabase
                .from('auction_nominations')
                .select('id, status, player_id, current_bid, base_price, highest_bidder_team_id, players(name, role)')
                .eq('auction_id', id)
                .eq('status', 'in_corso')
                .maybeSingle()

            if (error) {
                console.error('Errore recupero asta:', error)
                return
            }

            if (!freshNomination) return

            const [{ data: freshBids }, { data: freshWithdrawals }] = await Promise.all([
                supabase
                    .from('auction_bids')
                    .select('id, team_id, amount, created_at')
                    .eq('nomination_id', freshNomination.id),
                supabase
                    .from('auction_withdrawals')
                    .select('team_id')
                    .eq('nomination_id', freshNomination.id)
            ])

            const withdrawnIds = new Set<string>(
                (freshWithdrawals || []).map((row: any) => row.team_id)
            )

            const { teamId: winningTeamId, amount: winningAmount } = getBestActiveBid(
                (freshBids || []) as BidRow[],
                withdrawnIds
            )

            let finalWinningTeamId = winningTeamId
            let finalWinningAmount = winningAmount
            const activeTeams = teamsData.filter((team) => !withdrawnIds.has(team.id))

            if (!finalWinningTeamId) {
                if (activeTeams.length === 1) {
                    finalWinningTeamId = activeTeams[0].id
                    finalWinningAmount = freshNomination.base_price || 1
                } else {
                    alert('Non è possibile chiudere l’asta: non ci sono offerte valide.')
                    return
                }
            }

            if (finalWinningAmount <= 0) {
                finalWinningAmount = freshNomination.base_price || 1
            }

            const { error: closeError } = await supabase
                .from('auction_nominations')
                .update({
                    status: 'chiusa',
                    current_bid: finalWinningAmount,
                    highest_bidder_team_id: finalWinningTeamId
                })
                .eq('id', freshNomination.id)
                .eq('status', 'in_corso')

            if (closeError) throw closeError

            const playerId = freshNomination.player_id
            const playerData = freshNomination.players as any
            const playerName = playerData?.name
            const playerRole = playerData?.role

            const { data: existingTx } = await supabase
                .from(transactionsTable())
                .select('id')
                .eq('auction_id', id)
                .eq('player_id', playerId)
                .maybeSingle()

            if (!existingTx) {
                const { error: txError } = await supabase
                    .from(transactionsTable())
                    .insert({
                        auction_id: id,
                        team_id: finalWinningTeamId,
                        player_id: playerId,
                        player_name: playerName,
                        role: playerRole,
                        price: finalWinningAmount
                    })

                if (txError) throw txError

                const { error: playerError } = await supabase
                    .from(rosterTable())
                    .insert({
                        auction_id: id,
                        team_id: finalWinningTeamId,
                        player_id: playerId,
                        player_name: playerName,
                        role: playerRole,
                        price: finalWinningAmount
                    })

                if (playerError) throw playerError

                setTeamRosters((prev) => {
                    if (!finalWinningTeamId || !prev[finalWinningTeamId]) return prev
                    const currentTeamRoster = prev[finalWinningTeamId]
                    const alreadyExists = currentTeamRoster.some((p) => p.player_id === playerId)
                    if (alreadyExists) return prev

                    const newPlayerEntry = {
                        player_id: playerId,
                        player_name: playerName,
                        role: playerRole,
                        price: finalWinningAmount
                    }

                    return {
                        ...prev,
                        [finalWinningTeamId]: [...currentTeamRoster, newPlayerEntry]
                    }
                })

                if (finalWinningTeamId === myTeamId) {
                    await fetchMyRoleCounts(myTeamId!)
                }

                const targetTeam = teamsData.find((team) => team.id === finalWinningTeamId)
                if (targetTeam && !isDemoRef.current) {
                    const newBudget = Math.max(0, (targetTeam.budget || 0) - finalWinningAmount)
                    const { error: budgetError } = await supabase
                        .from('league_teams')
                        .update({ budget: newBudget })
                        .eq('id', finalWinningTeamId)

                    if (budgetError) {
                        console.error('Errore aggiornamento budget:', budgetError)
                    }
                }
            }

            let nextTurnTeamId: string | null = null
            let nextRequiredRole: string = requiredRole

            const { data: roleRows, error: roleRowsError } = await supabase
                .from(rosterTable())
                .select('team_id')
                .eq('auction_id', id)
                .eq('role', playerRole)

            if (roleRowsError) {
                console.error('Errore conteggio ruoli per avanzamento turno:', roleRowsError)
            }

            const roleCountByTeam: Record<string, number> = {}
            ; (roleRows || []).forEach((row: any) => {
                roleCountByTeam[row.team_id] = (roleCountByTeam[row.team_id] || 0) + 1
            })

            const roleLimit = ROLE_LIMITS[playerRole] || 0
            const allTeamsRoleComplete =
                teamsData.length > 0 &&
                teamsData.every((team) => (roleCountByTeam[team.id] || 0) >= roleLimit)

            if (allTeamsRoleComplete) {
                const currentRoleIndex = ROLE_ORDER.indexOf(playerRole)
                const upcomingRole = ROLE_ORDER[currentRoleIndex + 1]

                if (upcomingRole) {
                    nextRequiredRole = upcomingRole
                    nextTurnTeamId = teamsData[0]?.id || null
                } else {
                    await fetchAuctionStats()
                    await supabase
                        .from('auctions')
                        .update({ status: 'conclusa' })
                        .eq('id', id)

                    setIsAuctionEnded(true)
                    return
                }
            } else {
                nextTurnTeamId = getNextTurnTeamId(currentTurnTeamId, teamsData)
            }

            if (nextTurnTeamId || allTeamsRoleComplete) {
                const { error: turnError } = await supabase
                    .from('auctions')
                    .update({
                        current_turn_team_id: nextTurnTeamId,
                        required_role: nextRequiredRole
                    })
                    .eq('id', id)

                if (turnError) {
                    console.error('Errore aggiornamento turno:', turnError)
                } else {
                    setCurrentTurnTeamId(nextTurnTeamId)
                    setRequiredRole(nextRequiredRole)
                    setAuction((prev: any) =>
                        prev
                            ? {
                                ...prev,
                                current_turn_team_id: nextTurnTeamId,
                                required_role: nextRequiredRole
                            }
                            : prev
                    )
                }
            }

            setCurrentNomination(null)
            setCurrentBid(0)
            setHighestTeamId(null)
            setBids([])
            setWithdrawnTeamIds(new Set())
            setWithdrawalMessages([])

            await fetchParticipantsAndTeams()
        } catch (error) {
            console.error('Errore chiusura asta:', error)
            alert('Errore durante la chiusura dell’asta.')
        } finally {
            finalizingRef.current = false
        }
    }

    const handleWithdraw = async (options?: { silent?: boolean }) => {
        if (!currentNomination || !myTeamId || isWithdrawing) return
        if (withdrawnTeamIds.has(myTeamId)) return

        if (highestTeamId === myTeamId) {
            if (!options?.silent) {
                alert('Sei in vantaggio con l’offerta più alta: non puoi ritirarti da questa asta.')
            }
            return
        }

        if (!options?.silent) {
            const confirmed = window.confirm(
                'Vuoi davvero ritirarti da questa asta? Non potrai più fare offerte su questo giocatore.'
            )
            if (!confirmed) return
        }

        setIsWithdrawing(true)

        try {
            const { error } = await supabase
                .from('auction_withdrawals')
                .insert({
                    auction_id: id,
                    nomination_id: currentNomination.id,
                    team_id: myTeamId
                })

            if (error) {
                if (error.code === '23505') return
                throw error
            }

            const myTeamName =
                teamsData.find((team) => team.id === myTeamId)?.name || 'Squadra'

            const nextWithdrawn = new Set(withdrawnTeamIds)
            nextWithdrawn.add(myTeamId)

            setWithdrawnTeamIds(nextWithdrawn)
            setWithdrawalMessages((prev) => [
                ...prev,
                {
                    id: Date.now(),
                    team_id: myTeamId,
                    created_at: new Date().toISOString(),
                    teamName: myTeamName
                }
            ])

            const activeTeams = teamsData.filter((team) => !nextWithdrawn.has(team.id))
            if (activeTeams.length === 1) {
                await finalizeAuctionItem()
            }
        } catch (error) {
            console.error('Errore ritiro:', error)
            alert('Non è stato possibile ritirarsi dall’asta.')
        } finally {
            setIsWithdrawing(false)
        }
    }

    const handleNominatePlayer = async (playerId: number, playerRole: string) => {
        const currentCount = myRoleCounts[playerRole] || 0
        const limit = ROLE_LIMITS[playerRole]

        if (currentCount >= limit) {
            alert(`Hai raggiunto il limite massimo di ${limit} per il ruolo ${ROLE_NAMES[playerRole]}. Il turno passa alla prossima squadra.`)
            const nextTeamId = getNextTurnTeamId(myTeamId, teamsData)
            await supabase.from('auctions').update({ current_turn_team_id: nextTeamId }).eq('id', id)
            return
        }

        if (isSubmitting) return

        if (!myTeamId || currentTurnTeamId !== myTeamId) {
            alert('Non è il tuo turno di chiamata.')
            return
        }

        if (currentNomination) {
            alert('C’è già un giocatore all’asta.')
            return
        }

        const basePrice = parseInt(basePriceValue)
        if (isNaN(basePrice) || basePrice < 1) {
            alert('Il prezzo base deve essere almeno 1 CR.')
            return
        }

        setIsSubmitting(true)

        try {
            const assignedPlayerIds = await fetchAssignedPlayerIds()
            if (assignedPlayerIds.has(playerId)) {
                alert('Questo giocatore è già assegnato a una squadra e non può essere messo all’asta.')
                return
            }

            const { error } = await supabase.rpc('nominate_player', {
                p_auction_id: id,
                p_player_id: playerId
            })

            if (error) throw error

            const { data: newNomination, error: nominationError } = await supabase
                .from('auction_nominations')
                .select('id')
                .eq('auction_id', id)
                .eq('player_id', playerId)
                .eq('status', 'in_corso')
                .maybeSingle()

            if (nominationError || !newNomination) {
                throw nominationError || new Error('Impossibile recuperare la nuova asta.')
            }

            const { error: priceError } = await supabase
                .from('auction_nominations')
                .update({
                    base_price: basePrice,
                    current_bid: basePrice,
                    highest_bidder_team_id: myTeamId
                })
                .eq('id', newNomination.id)

            if (priceError) throw priceError

            const { error: bidError } = await supabase
                .from('auction_bids')
                .insert({
                    auction_id: id,
                    nomination_id: newNomination.id,
                    team_id: myTeamId,
                    amount: basePrice
                })

            if (bidError) throw bidError

            setBids([])
            setWithdrawnTeamIds(new Set())
            setWithdrawalMessages([])
            setIsNominateModalOpen(false)
            setBasePriceValue('1')

            await fetchCurrentNomination()
        } catch (error) {
            console.error('Errore chiamata:', error)
            alert('Errore durante la chiamata del giocatore. Riprova.')
        } finally {
            setIsSubmitting(false)
        }
    }

    const handlePlaceBid = async (newAmount: number, skipRoleBudgetWarning = false) => {
        if (!currentNomination || !myTeamId) return

        if (withdrawnTeamIds.has(myTeamId)) {
            alert('Ti sei ritirato da questa asta.')
            return
        }

        if (highestTeamId === myTeamId) {
            alert('Sei già in vantaggio: non puoi rilanciare contro la tua stessa offerta.')
            return
        }

        if (isPlacingBidRef.current) return

        if (Date.now() < cooldownEndsAt) {
            alert('Un’offerta è appena stata registrata: attendi qualche secondo prima di rilanciare.')
            return
        }

        if (newAmount <= currentBid) {
            alert("L'offerta deve essere superiore all'offerta corrente!")
            return
        }

        if (newAmount > myBudget) {
            alert("Non hai abbastanza Crediti (CR) per effettuare questa offerta!")
            return
        }

        if (myRoleBudget !== null && !skipRoleBudgetWarning) {
            const myPreviousBestBid = bids
                .filter((bid) => bid.team_id === myTeamId)
                .reduce((max, bid) => Math.max(max, bid.amount), 0)

            const effectiveCostDelta = newAmount - myPreviousBestBid
            const roleBudgetRemaining = myRoleBudget - myRoleSpent

            if (effectiveCostDelta > roleBudgetRemaining) {
                const exceededAmount = effectiveCostDelta - roleBudgetRemaining
                setPendingBidAmount(newAmount)
                setPendingRoleBudgetExceeded(exceededAmount)
                setIsRoleBudgetWarningOpen(true)
                return
            }
        }

        isPlacingBidRef.current = true
        setIsPlacingBid(true)

        try {
            // The whole bid (lock, cooldown, stale-bid check, budget, writes) is validated and
            // applied atomically by the database, so simultaneous bids are handled one at a time
            const { data: result, error: rpcError } = await supabase.rpc('place_bid', {
                p_nomination_id: currentNomination.id,
                p_team_id: myTeamId,
                p_amount: newAmount,
                p_expected_bid: currentBid,
                p_cooldown_ms: BID_COOLDOWN_MS
            })

            if (rpcError || !result) {
                console.error('Errore place_bid:', rpcError)
                alert("Errore durante l'offerta. Riprova.")
                return
            }

            switch (result.status) {
                case 'ok': {
                    const bidRow = result.bid as BidRow
                    setBids((prev) =>
                        prev.some((bid) => bid.id === bidRow.id) ? prev : [...prev, bidRow]
                    )
                    setCurrentBid(newAmount)
                    setHighestTeamId(myTeamId)
                    setCustomBidValue('')
                    return
                }
                case 'cooldown':
                    setCooldownNow(Date.now())
                    setCooldownEndsAt(Date.now() + (result.retry_after_ms ?? BID_COOLDOWN_MS))
                    return
                case 'outdated':
                    alert('Un’altra offerta è stata appena registrata. Controlla l’offerta corrente e riprova.')
                    await fetchCurrentNomination()
                    return
                case 'already_leading':
                    alert('Sei già in vantaggio: non puoi rilanciare contro la tua stessa offerta.')
                    await fetchCurrentNomination()
                    return
                case 'withdrawn':
                    alert('Ti sei ritirato da questa asta.')
                    return
                case 'insufficient_budget':
                    alert('Non hai abbastanza Crediti (CR) per effettuare questa offerta!')
                    return
                case 'too_low':
                    alert("L'offerta deve essere superiore all'offerta corrente!")
                    await fetchCurrentNomination()
                    return
                case 'closed':
                    alert('Questa asta è già stata chiusa.')
                    await fetchCurrentNomination()
                    return
                default:
                    alert("Errore durante l'offerta. Riprova.")
            }
        } finally {
            isPlacingBidRef.current = false
            setIsPlacingBid(false)
        }
    }

    const confirmRoleBudgetBid = async () => {
        if (pendingBidAmount === null) return
        const amount = pendingBidAmount

        setIsRoleBudgetWarningOpen(false)
        setPendingBidAmount(null)
        setPendingRoleBudgetExceeded(0)

        await handlePlaceBid(amount, true)
    }

    useEffect(() => {
        if (!id) return
        let isMounted = true
        const initId = ++initSequenceRef.current
        const channelTopic = `auction-room-${id}`

        async function initAuctionRoom() {
            const { data: { session } } = await supabase.auth.getSession()
            if (!session?.user) {
                router.push('/login')
                return
            }

            const { data: profile } = await supabase
                .from('profiles')
                .select('role')
                .eq('id', session.user.id)
                .maybeSingle()

            if (!isMounted || initId !== initSequenceRef.current) return

            setIsAdmin(profile?.role === 'admin')
            await loadUserTargets()

            const { data: auctionData } = await supabase
                .from('auctions')
                .select('*')
                .eq('id', id)
                .maybeSingle()

            if (!auctionData) {
                router.push('/')
                return
            }

            setAuction(auctionData)
            isDemoRef.current = !!auctionData.is_demo

            if (auctionData.status === 'conclusa') {
                setIsAuctionEnded(true)
                fetchAuctionStats()
            }

            const initialRole = auctionData.required_role || 'P'
            setRequiredRole(initialRole)
            setCurrentTurnTeamId(auctionData.current_turn_team_id || null)

            const { data: realTeams } = await supabase.from('teams').select('*')
            if (realTeams && isMounted) {
                setRealTeamsData(realTeams)
            }

            const { data: teamData } = await supabase
                .from('league_teams')
                .select('id, budget')
                .eq('user_id', session.user.id)
                .maybeSingle()

            if (teamData && isMounted) {
                setMyTeamId(teamData.id)
                myTeamIdRef.current = teamData.id
                const [adjustedTeam] = await withDemoBudgets([teamData])
                setMyBudget(adjustedTeam.budget || 0)

                await fetchRoleBudgetInfo(teamData.id, initialRole)
                await fetchMyRoleCounts(teamData.id)
            }

            const fetchedTeams = await fetchParticipantsAndTeams()
            let activeTurnId = auctionData.current_turn_team_id

            if (!activeTurnId && fetchedTeams.length > 0) {
                activeTurnId = fetchedTeams[0]?.id
                await supabase
                    .from('auctions')
                    .update({ current_turn_team_id: activeTurnId })
                    .eq('id', id)
            }

            setCurrentTurnTeamId(activeTurnId || null)
            await fetchCurrentNomination()
            setLoading(false)

            const existingChannel = supabase
                .getChannels()
                .find((ch: any) => ch.topic === `realtime:${channelTopic}`)

            if (existingChannel) {
                await supabase.removeChannel(existingChannel)
            }

            if (!isMounted || initId !== initSequenceRef.current) return

            const channel = supabase
                .channel(channelTopic)
                .on(
                    'postgres_changes',
                    { event: '*', schema: 'public', table: 'auctions', filter: `id=eq.${id}` },
                    async (payload: any) => {
                        if (!isMounted) return
                        if (payload.eventType === 'DELETE') {
                            router.push('/')
                            return
                        }
                        if (!payload.new) return
                        const previousTurn = currentTurnTeamId
                        const newTurn = payload.new.current_turn_team_id || null

                        setAuction(payload.new)
                        setCurrentTurnTeamId(newTurn)

                        if (payload.new.status === 'conclusa') {
                            setIsAuctionEnded(true)
                            await fetchAuctionStats()
                        }

                        const newRole = payload.new.required_role || 'P'
                        setRequiredRole(newRole)

                        if (teamData?.id) {
                            await fetchRoleBudgetInfo(teamData.id, newRole)
                        }

                        if (isCongratulationModalOpen && newTurn !== previousTurn) {
                            setIsCongratulationModalOpen(false)
                            setCongratulatedPlayer(null)
                            await fetchCurrentNomination()
                        }
                    }
                )
                .on(
                    'postgres_changes',
                    { event: '*', schema: 'public', table: 'auction_nominations', filter: `auction_id=eq.${id}` },
                    async (payload: any) => {
                        if (!isMounted) return

                        if (payload.new?.status === 'in_corso') {
                            await fetchCurrentNomination()
                            return
                        }

                        if (payload.new?.status === 'chiusa') {
                            const { data: closedNomination } = await supabase
                                .from('auction_nominations')
                                .select('id, player_id, current_bid, base_price, highest_bidder_team_id, status, players(*)')
                                .eq('id', payload.new.id)
                                .maybeSingle()

                            if (closedNomination && closedNomination.highest_bidder_team_id) {
                                await showAuctionResult(closedNomination)
                                const wonTeamId = closedNomination.highest_bidder_team_id

                                setTeamRosters((prev) => {
                                    if (!prev[wonTeamId]) return prev
                                    const next = { ...prev }
                                    delete next[wonTeamId]
                                    return next
                                })
                            }

                            setCurrentNomination(null)
                            setCurrentBid(0)
                            setHighestTeamId(null)
                            setBids([])
                            setWithdrawnTeamIds(new Set())
                            setWithdrawalMessages([])

                            await fetchParticipantsAndTeams()

                            if (teamData?.id) {
                                await refreshMyTeamData(teamData.id)
                                await fetchMyRoleCounts(teamData.id)
                            }
                        }
                    }
                )
                .on(
                    'postgres_changes',
                    { event: '*', schema: 'public', table: 'auction_bids', filter: `auction_id=eq.${id}` },
                    async () => {
                        if (!isMounted) return
                        const { data: nomination } = await supabase
                            .from('auction_nominations')
                            .select('id')
                            .eq('auction_id', id)
                            .eq('status', 'in_corso')
                            .maybeSingle()

                        if (nomination) {
                            await fetchBids(nomination.id)
                            await fetchCurrentNomination()
                        }
                    }
                )
                .on(
                    'postgres_changes',
                    { event: '*', schema: 'public', table: 'auction_withdrawals', filter: `auction_id=eq.${id}` },
                    async () => {
                        if (!isMounted) return
                        const { data: nomination } = await supabase
                            .from('auction_nominations')
                            .select('id')
                            .eq('auction_id', id)
                            .eq('status', 'in_corso')
                            .maybeSingle()

                        if (nomination) {
                            await fetchWithdrawals(nomination.id)
                        }
                    }
                )
                .on(
                    'postgres_changes',
                    { event: '*', schema: 'public', table: 'league_teams' },
                    async (payload: any) => {
                        if (!isMounted || isDemoRef.current) return
                        if (payload.new) {
                            setTeamsData((prev) => {
                                const exists = prev.some((team) => team.id === payload.new.id)
                                if (exists) {
                                    return prev.map((team) =>
                                        team.id === payload.new.id ? { ...team, ...payload.new } : team
                                    )
                                }
                                return prev
                            })

                            if (payload.new.id === teamData?.id) {
                                setMyBudget(payload.new.budget || 0)
                                await fetchRoleBudgetInfo(payload.new.id, requiredRole)
                            }
                        }
                    }
                )
                .on(
                    'broadcast',
                    { event: 'auction_terminated' },
                    () => {
                        if (!isMounted) return
                        router.push('/')
                    }
                )
                .on(
                    'broadcast',
                    { event: 'auction_continue' },
                    async () => {
                        if (!isMounted) return
                        setIsCongratulationModalOpen(false)
                        setCongratulatedPlayer(null)
                        await fetchCurrentNomination()
                        if (teamData?.id) {
                            await fetchMyRoleCounts(teamData.id)
                        }
                    }
                )

            auctionChannelRef.current = channel
            await channel.subscribe()
        }

        initAuctionRoom()

        return () => {
            isMounted = false
            initSequenceRef.current++
            if (auctionChannelRef.current) {
                supabase.removeChannel(auctionChannelRef.current)
                auctionChannelRef.current = null
            }
        }
    }, [id, router])

    useEffect(() => {
        if (!congratulatedPlayer) return
        if (!congratulatedPlayer.isMyTeam) return
        if (congratulatedPlayer.role !== 'P') return

        checkGkSlotOffer(congratulatedPlayer)
    }, [congratulatedPlayer])

    useEffect(() => {
        async function loadPlayers() {
            if (!isNominateModalOpen) return

            await loadUserTargets()

            let assignedPlayerIds: Map<number | string, string>
            try {
                assignedPlayerIds = await fetchAssignedPlayerIds()
            } catch (assignedError) {
                console.error('Errore recupero giocatori assegnati:', assignedError)
                return
            }

            const ownerIds = Array.from(new Set(assignedPlayerIds.values()))
            const ownerNameById: Record<string, string> = {}
            if (ownerIds.length > 0) {
                const { data: ownerTeams } = await supabase
                    .from('league_teams')
                    .select('id, name')
                    .in('id', ownerIds)
                    ; (ownerTeams || []).forEach((t: any) => {
                        ownerNameById[t.id] = t.name
                    })
            }
            const ownersByPlayer: Record<string, string> = {}
            assignedPlayerIds.forEach((teamId, playerId) => {
                ownersByPlayer[String(playerId)] = ownerNameById[teamId] || 'un’altra squadra'
            })
            setAssignedOwners(ownersByPlayer)

            let query = supabase
                .from('players')
                .select('*')
                .eq('is_out', false)
                .order('name', { ascending: true })

            if (requiredRole) {
                query = query.eq('role', requiredRole)
            }

            const { data, error } = await query

            if (!error && data) {
                const unassignedPlayers = data

                const uniqueTeams = Array.from(
                    new Set(unassignedPlayers.map((p: any) => p.team).filter(Boolean))
                ) as string[]

                setAvailableTeamsList(uniqueTeams.sort())

                let filtered = unassignedPlayers

                if (searchQuery.trim()) {
                    filtered = filtered.filter((p: any) =>
                        p.name.toLowerCase().includes(searchQuery.toLowerCase())
                    )
                }

                if (selectedTeamFilter) {
                    filtered = filtered.filter((p: any) => p.team === selectedTeamFilter)
                }

                if (onlyTargets) {
                    filtered = filtered.filter((p: any) => targetPlayerIds.has(p.id))
                }

                setAvailablePlayers(filtered)
            }
        }

        loadPlayers()
    }, [isNominateModalOpen, requiredRole, searchQuery, selectedTeamFilter, onlyTargets, id])

    const currentTurnTeamName =
        teamsData.find((team) => team.id === currentTurnTeamId)?.name || 'Nessuna squadra'

    const highestBidderName =
        teamsData.find((team) => team.id === highestTeamId)?.name || 'Nessuno'

    const roleDisplay = ROLE_NAMES[requiredRole] || requiredRole
    const isRoleBudgetExceeded = myRoleBudget !== null && myRoleSpent > myRoleBudget

    const currentRoleCode = currentNomination?.players?.role || requiredRole
    const currentRoleCount = myRoleCounts[currentRoleCode] || 0
    const currentRoleLimit = ROLE_LIMITS[currentRoleCode] || 99
    const isRoleFull = currentRoleCount >= currentRoleLimit

    useEffect(() => {
        if (!currentNomination || !myTeamId) return
        if (withdrawnTeamIds.has(myTeamId)) return
        if (isRoleFull) {
            handleWithdraw({ silent: true })
        }
    }, [currentNomination?.id, myTeamId, isRoleFull, withdrawnTeamIds])

    const canNominate =
        !!myTeamId &&
        !!currentTurnTeamId &&
        currentTurnTeamId === myTeamId &&
        !currentNomination

    // Se è il mio turno di chiamata ma ho già completato lo slot per il ruolo
    // richiesto, passo il turno automaticamente: non serve più che io (o
    // chiunque sia distratto/assente) clicchi manualmente "Passa il turno".
    // Il ref evita doppie chiamate se l'effetto si ri-esegue più volte per lo
    // stesso turno (es. re-render dovuti a teamsData).
    const autoPassedTurnRef = useRef<string | null>(null)

    useEffect(() => {
        if (!canNominate) return
        const myRequiredRoleCount = myRoleCounts[requiredRole] || 0
        const requiredRoleLimit = ROLE_LIMITS[requiredRole] || 99
        if (myRequiredRoleCount < requiredRoleLimit) return
        if (autoPassedTurnRef.current === currentTurnTeamId) return

        autoPassedTurnRef.current = currentTurnTeamId
        handlePassTurn({ silent: true })
    }, [canNominate, requiredRole, myRoleCounts, currentTurnTeamId])

    const hasWithdrawn = !!myTeamId && withdrawnTeamIds.has(myTeamId)
    const activeTeams = teamsData.filter((team) => !withdrawnTeamIds.has(team.id))
    const amHighestBidder = !!myTeamId && highestTeamId === myTeamId

    if (loading) {
        return (
            <div className="min-h-screen bg-background flex items-center justify-center">
                <div className="w-8 h-8 border-4 border-primary rounded-full animate-spin" />
            </div>
        )
    }

    if (isAuctionEnded) {
        const stats = auctionStats

        return (
            <div className="min-h-screen bg-background text-foreground font-sans p-4 md:p-8 flex items-center justify-center">
                <div className="max-w-3xl w-full bg-surface-elevated/80 border border-border rounded-2xl p-8 text-center space-y-6 shadow-2xl">
                    <div className="w-16 h-16 bg-accent/15 border border-accent/30 rounded-2xl flex items-center justify-center mx-auto text-accent">
                        <Trophy className="w-8 h-8" />
                    </div>

                    <div className="space-y-2">
                        <h1 className="text-2xl font-black uppercase text-white">Asta Conclusa!</h1>
                        <p className="text-sm text-muted">
                            Tutti i ruoli e le chiamate sono stati completati con successo.
                        </p>
                    </div>

                    {isLoadingAuctionStats && !stats && (
                        <div className="flex items-center justify-center gap-2 text-muted text-sm py-6">
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Calcolo statistiche...
                        </div>
                    )}

                    {stats && (
                        <div className="text-left space-y-4">
                            {stats.topPickOverall && (
                                <div className="bg-surface/60 border border-accent/30 rounded-xl p-4">
                                    <p className="text-[11px] font-black uppercase tracking-wider text-accent mb-1">
                                        Colpo più caro dell'asta
                                    </p>
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <span className="font-bold text-white mr-5">
                                                {stats.topPickOverall.playerName}&nbsp;
                                            </span>
                                            <span className="text-xs text-muted ml-5">
                                                &nbsp;{ROLE_NAMES[stats.topPickOverall.role] || stats.topPickOverall.role} · {stats.topPickOverall.teamName}
                                            </span>
                                        </div>
                                        <span className="font-black text-accent">
                                            {stats.topPickOverall.price} CR
                                        </span>
                                    </div>
                                </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                {stats.topSpender && (
                                    <div className="bg-surface/60 border border-border rounded-xl p-4">
                                        <p className="text-[11px] font-black uppercase tracking-wider text-muted mb-1">
                                            Ha speso di più
                                        </p>
                                        <div className="flex items-center justify-between">
                                            <span className="font-bold text-white text-sm">
                                                {stats.topSpender.teamName}
                                            </span>
                                            <span className="font-black text-success text-sm">
                                                {stats.topSpender.spent} CR
                                            </span>
                                        </div>
                                    </div>
                                )}

                                {stats.lowestSpender && (
                                    <div className="bg-surface/60 border border-border rounded-xl p-4">
                                        <p className="text-[11px] font-black uppercase tracking-wider text-muted mb-1">
                                            Ha speso di meno
                                        </p>
                                        <div className="flex items-center justify-between">
                                            <span className="font-bold text-white text-sm">
                                                {stats.lowestSpender.teamName}
                                            </span>
                                            <span className="font-black text-success text-sm">
                                                {stats.lowestSpender.spent} CR
                                            </span>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {Object.keys(stats.topPickByRole || {}).length > 0 && (
                                <div className="bg-surface/60 border border-border rounded-xl p-4">
                                    <p className="text-[11px] font-black uppercase tracking-wider text-muted mb-2">
                                        Colpo più caro per ruolo
                                    </p>
                                    <div className="space-y-1.5">
                                        {ROLE_ORDER.filter((role) => stats.topPickByRole[role]).map((role) => {
                                            const pick = stats.topPickByRole[role]
                                            return (
                                                <div key={role} className="flex items-center justify-between text-sm">
                                                    <span className="text-muted">
                                                        <span className="text-muted-2 mr-1">{ROLE_NAMES[role]}: </span>
                                                        <span className="text-white font-semibold">{pick.playerName}</span>
                                                        <span className="text-muted-2 ml-1">({pick.teamName})</span>
                                                    </span>
                                                    <span className="font-black text-accent shrink-0 ml-2">
                                                        {pick.price} CR
                                                    </span>
                                                </div>
                                            )
                                        })}
                                    </div>
                                </div>
                            )}

                            {Object.keys(stats.topPickByTeam || {}).length > 0 && (
                                <div className="bg-surface/60 border border-border rounded-xl p-4">
                                    <p className="text-[11px] font-black uppercase tracking-wider text-muted mb-2">
                                        Acquisto più caro per squadra
                                    </p>
                                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                                        {Object.values(stats.topPickByTeam)
                                            .sort((a: any, b: any) => b.price - a.price)
                                            .map((pick: any) => (
                                                <div key={pick.teamId} className="flex items-center justify-between text-sm">
                                                    <span className="text-muted">
                                                        <span className="text-white font-semibold">{pick.teamName}</span>
                                                        <span className="text-muted-2 ml-1">— {pick.playerName}</span>
                                                    </span>
                                                    <span className="font-black text-accent shrink-0 ml-2">
                                                        {pick.price} CR
                                                    </span>
                                                </div>
                                            ))}
                                    </div>
                                </div>
                            )}

                            {stats.residualBudgets?.length > 0 && (
                                <div className="bg-surface/60 border border-border rounded-xl p-4">
                                    <p className="text-[11px] font-black uppercase tracking-wider text-muted mb-2">
                                        Budget residuo per squadra
                                    </p>
                                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                                        {stats.residualBudgets.map((t: any) => (
                                            <div key={t.teamId} className="flex items-center justify-between text-sm">
                                                <span className="text-muted">{t.teamName}</span>
                                                <span className="font-black text-foreground shrink-0 ml-2">
                                                    {t.budget} CR
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    <div className="pt-4 border-t border-border/60 flex gap-3">
                        <button
                            onClick={() => router.push('/')}
                            className="w-full py-3 bg-primary hover:bg-primary-hover text-white rounded-xl font-black text-xs uppercase tracking-wider transition"
                        >
                            Torna alla dashboard
                        </button>
                    </div>
                </div>
            </div>
        )
    }

    return (
        <div className="min-h-screen bg-background text-foreground font-sans p-4 md:p-8 flex flex-col">
            <header className="max-w-7xl mx-auto w-full flex flex-wrap items-center justify-between pb-6 border-b border-border gap-3">
                <h1 className="text-lg font-black uppercase flex items-center gap-2">
                    <Gavel className="w-5 h-5 text-primary" />
                    Asta Live
                    {isDemo && (
                        <span className="px-2 py-0.5 rounded-md bg-info/15 text-info border border-info/30 text-[10px] font-black tracking-wider">
                            DEMO · nessun budget o giocatore verrà modificato
                        </span>
                    )}
                </h1>

                <div className="flex items-center gap-2">
                    {isAdmin && (
                        <button
                            onClick={handleTerminateAuction}
                            disabled={isTerminatingAuction}
                            className="px-3 py-1 bg-danger/15 hover:bg-danger/25 disabled:opacity-50 border border-danger/40 text-danger-hover rounded-lg text-xs font-black uppercase transition"
                        >
                            {isTerminatingAuction ? 'Terminazione...' : 'Termina asta'}
                        </button>
                    )}

                    {myRoleBudget !== null && (
                        <div
                            className={`px-3 py-1 rounded-lg text-xs font-black uppercase flex items-center gap-1.5 transition-all ${isRoleBudgetExceeded
                                ? 'bg-danger/15 border border-danger/50 text-danger animate-pulse'
                                : 'bg-primary/10 border border-primary/20 text-primary-hover'
                                }`}
                        >
                            <Wallet className="w-3.5 h-3.5" />
                            Budget {roleDisplay}:{' '}
                            <span className="font-black">
                                {myRoleBudget - myRoleSpent} CR
                            </span>
                            <span
                                className={`font-normal ${isRoleBudgetExceeded ? 'text-danger-hover' : 'text-muted-2'}`}
                            >
                                / {myRoleBudget}
                            </span>
                        </div>
                    )}

                    <div className="px-3 py-1 bg-accent/10 border border-accent/20 rounded-lg text-accent text-xs font-black uppercase">
                        Budget Tot: {myBudget} CR
                    </div>

                    <div className="px-3 py-1 bg-success/10 border border-success/20 rounded-lg text-success text-xs font-black uppercase flex items-center gap-2">
                        <span>ROSA: {(myRoleCounts.P + myRoleCounts.D + myRoleCounts.C + myRoleCounts.A)}/25</span>
                        <span className="text-muted-2 font-normal">|</span>
                        <span className="text-[10px] text-muted">
                            P:{myRoleCounts.P} D:{myRoleCounts.D} C:{myRoleCounts.C} A:{myRoleCounts.A}
                        </span>
                    </div>
                </div>
            </header>

            <main className="max-w-7xl mx-auto w-full grid grid-cols-1 lg:grid-cols-3 gap-6 py-6 flex-1">
                <div className="lg:col-span-2 space-y-6">
                    {currentNomination ? (
                        <div className="bg-surface-elevated/60 border border-border/80 rounded-2xl p-6 md:p-8 space-y-6">
                            <div className="flex justify-between items-start gap-4">
                                <div>
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-xs font-bold uppercase px-3 py-1 bg-primary/10 text-primary border border-primary/20 rounded-lg">
                                            {ROLE_NAMES[currentNomination.players?.role] || currentNomination.players?.role}
                                        </span>

                                        <span className="text-xs font-bold uppercase px-3 py-1 bg-white-500/10 text-white-400 border border-white-500/20 rounded-lg">
                                            {currentNomination.players?.team}
                                        </span>

                                        {targetPlayerIds.has(currentNomination.players?.id) && (
                                            <span className="px-2.5 py-1 bg-accent/20 border border-accent/40 text-accent text-xs font-extrabold rounded-full uppercase tracking-wider">
                                                ⭐ Obiettivo
                                            </span>
                                        )}

                                        {targetReplacementNames[currentNomination.players?.id] && (
                                            <span className="px-2.5 py-1 bg-primary/10 border border-primary/20 text-primary text-xs font-bold rounded-full">
                                                Sostituirebbe: {targetReplacementNames[currentNomination.players.id]}
                                            </span>
                                        )}

                                        {targetPlayerIds.has(currentNomination.players?.id) && (
                                            <span
                                                className={`px-3 py-1 text-xs font-semibold uppercase tracking-wider rounded-full bg-info/10 text-info border border-info/30 flex items-center gap-1 ${currentBid > currentNomination.players.fvm ? 'animate-pulse text-danger border-danger bg-danger/10' : ''}`}
                                            >
                                                💎 Fanta-valore Medio: {currentNomination.players.fvm}
                                            </span>
                                        )}
                                    </div>

                                    <h2 className="text-3xl font-black uppercase text-white mt-3">
                                        {currentNomination.players?.name}
                                    </h2>

                                    <p className="text-muted text-xs mt-2">
                                        Chiamato da{' '}
                                        <span className="text-accent font-bold">
                                            {currentTurnTeamName}
                                        </span>
                                    </p>
                                </div>

                                <div className="text-right">
                                    <span className="text-xs text-muted uppercase font-semibold">
                                        Offerta
                                    </span>
                                    <span className="text-5xl font-black text-accent block">
                                        {currentBid} CR
                                    </span>
                                </div>
                            </div>

                            <div className="flex justify-between items-center bg-surface/60 p-3 rounded-xl border border-border/50 flex-wrap gap-2">
                                <div className="text-xs font-bold text-muted uppercase">
                                    In vantaggio:{' '}
                                    <span className="text-white font-black">
                                        {highestBidderName}
                                    </span>
                                </div>

                                <div className="text-xs font-black text-muted bg-surface-elevated px-3 py-1 rounded-lg">
                                    Squadre ancora in gara: {activeTeams.length}
                                </div>
                            </div>

                            {withdrawalMessages.length > 0 && (
                                <div className="bg-danger/5 border border-danger/20 rounded-xl p-4">
                                    <div className="flex items-center gap-2 text-xs font-black uppercase text-danger-hover mb-3">
                                        <LogOut className="w-4 h-4" />
                                        Ritiri
                                    </div>
                                    <div className="space-y-2">
                                        {withdrawalMessages.map((message) => (
                                            <div key={message.id} className="text-sm text-muted">
                                                🔥 <span className="font-black text-white">{message.teamName}</span> si è ritirata dall'asta
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {bids.length > 0 && (
                                <div className="bg-surface/60 border border-border/50 rounded-xl p-4">
                                    <h3 className="text-xs font-black uppercase text-muted mb-3">
                                        Ultime offerte
                                    </h3>
                                    <div className="space-y-2 max-h-40 overflow-y-auto">
                                        {bids.slice().reverse().map((bid) => {
                                            const team = teamsData.find((t) => t.id === bid.team_id)
                                            const withdrawn = withdrawnTeamIds.has(bid.team_id)

                                            return (
                                                <div
                                                    key={bid.id}
                                                    className={`flex justify-between items-center text-xs ${withdrawn ? 'opacity-40 line-through' : ''}`}
                                                >
                                                    <span className="font-bold">
                                                        {team?.name || 'Squadra'}
                                                    </span>
                                                    <span className="font-black text-accent">
                                                        {bid.amount} CR
                                                    </span>
                                                </div>
                                            )
                                        })}
                                    </div>
                                </div>
                            )}

                            {isRoleFull && (
                                <div className="bg-accent/10 border border-accent/30 rounded-xl p-3 text-center">
                                    <p className="text-xs font-black uppercase text-accent">
                                        ⚠️ Hai esaurito gli slot disponibili per questo ruolo ({currentRoleCount}/{currentRoleLimit}). Rilanci disabilitati.
                                    </p>
                                </div>
                            )}

                            {!hasWithdrawn ? (
                                <>
                                    {amHighestBidder ? (
                                        <div className="bg-success/10 border border-success/30 rounded-xl p-5 text-center">
                                            <div className="text-success text-sm font-black uppercase">
                                                Sei in vantaggio
                                            </div>
                                            <p className="text-xs text-muted mt-1">
                                                Non puoi rilanciare contro la tua stessa offerta.
                                            </p>
                                        </div>
                                    ) : (
                                        <>
                                            <div className="grid grid-cols-3 gap-3">
                                                <button
                                                    disabled={isRoleFull || isBidCoolingDown || isPlacingBid}
                                                    onClick={() => handlePlaceBid(currentBid + 1)}
                                                    className="py-3 bg-surface-elevated hover:bg-surface-hover disabled:opacity-45 disabled:cursor-not-allowed rounded-xl font-bold uppercase text-sm transition"
                                                >
                                                    +1
                                                </button>

                                                <button
                                                    disabled={isRoleFull || isBidCoolingDown || isPlacingBid}
                                                    onClick={() => handlePlaceBid(currentBid + 5)}
                                                    className="py-3 bg-surface-elevated hover:bg-surface-hover disabled:opacity-45 disabled:cursor-not-allowed rounded-xl font-bold uppercase text-sm transition"
                                                >
                                                    +5
                                                </button>

                                                <button
                                                    disabled={isRoleFull || isBidCoolingDown || isPlacingBid}
                                                    onClick={() => handlePlaceBid(currentBid + 10)}
                                                    className="py-3 bg-primary hover:bg-primary-hover disabled:opacity-45 disabled:cursor-not-allowed rounded-xl font-bold uppercase text-sm transition"
                                                >
                                                    +10
                                                </button>
                                            </div>

                                            <div className="flex gap-2 pt-2 border-t border-border/50">
                                                <input
                                                    type="number"
                                                    disabled={isRoleFull}
                                                    placeholder={isRoleFull ? "Slot ruolo esauriti" : `Offerta personalizzata (> ${currentBid})`}
                                                    value={customBidValue}
                                                    onChange={(e) => setCustomBidValue(e.target.value)}
                                                    className="flex-1 bg-surface border border-border disabled:opacity-45 disabled:cursor-not-allowed rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-primary"
                                                />

                                                <button
                                                    disabled={isRoleFull || isBidCoolingDown || isPlacingBid}
                                                    onClick={() => {
                                                        const value = parseInt(customBidValue)
                                                        if (isNaN(value) || value <= currentBid) {
                                                            alert("L'offerta deve essere superiore all'offerta corrente!")
                                                            return
                                                        }
                                                        handlePlaceBid(value)
                                                    }}
                                                    className="px-6 py-3 bg-success hover:brightness-110 disabled:opacity-45 disabled:cursor-not-allowed rounded-xl font-black text-xs uppercase transition"
                                                >
                                                    {isBidCoolingDown ? `Attendi ${cooldownSeconds}s` : 'Rilancia'}
                                                </button>
                                            </div>

                                            {isBidCoolingDown && (
                                                <p className="text-xs text-muted text-center">
                                                    Offerta appena registrata: potrai rilanciare tra {cooldownSeconds}s.
                                                </p>
                                            )}
                                        </>
                                    )}

                                    {!amHighestBidder && (
                                        <button
                                            onClick={() => handleWithdraw()}
                                            disabled={isWithdrawing}
                                            className="w-full py-3 bg-danger/20 hover:bg-danger/30 border border-danger/40 text-danger-hover rounded-xl font-black text-xs uppercase transition flex items-center justify-center gap-2"
                                        >
                                            <LogOut className="w-4 h-4" />
                                            {isWithdrawing ? 'Ritiro...' : "Ritirati dall'asta"}
                                        </button>
                                    )}
                                </>
                            ) : (
                                <div className="bg-danger/10 border border-danger/30 rounded-xl p-5 text-center">
                                    <LogOut className="w-8 h-8 text-danger mx-auto mb-2" />
                                    <p className="text-sm font-black uppercase text-danger-hover">
                                        Ti sei ritirato dall'asta
                                    </p>
                                    <p className="text-xs text-muted mt-1">
                                        Non puoi più fare offerte su questo giocatore.
                                    </p>
                                </div>
                            )}

                            {isAdmin && (
                                <div className="pt-4 border-t border-border/50">
                                    <button
                                        onClick={async () => {
                                            if (isClosingAuction) return
                                            const confirmed = window.confirm('Vuoi chiudere definitivamente questa asta?')
                                            if (!confirmed) return

                                            setIsClosingAuction(true)
                                            try {
                                                await finalizeAuctionItem()
                                            } finally {
                                                setIsClosingAuction(false)
                                            }
                                        }}
                                        disabled={isClosingAuction}
                                        className="w-full py-3 bg-primary hover:bg-primary-hover disabled:opacity-50 rounded-xl font-black text-xs uppercase transition"
                                    >
                                        {isClosingAuction ? 'Chiusura...' : 'Chiudi asta'}
                                    </button>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="bg-surface-elevated/40 border border-border/60 rounded-2xl p-12 text-center space-y-4">
                            <h3 className="text-xl font-black uppercase">
                                {canNominate && (myRoleCounts[requiredRole] || 0) >= ROLE_LIMITS[requiredRole]
                                    ? "Hai completato gli slot per il ruolo"
                                    : "In attesa della chiamata"
                                }
                            </h3>

                            <p className="text-xs text-muted">
                                {canNominate && (myRoleCounts[requiredRole] || 0) >= ROLE_LIMITS[requiredRole] ? (
                                    <span>
                                        Hai esaurito i posti disponibili per il ruolo di <span className="text-white font-bold">{roleDisplay}</span>. Il turno passa automaticamente alla prossima squadra.
                                    </span>
                                ) : (
                                    <span>
                                        È il turno di{' '}
                                        <span className="text-accent font-bold">
                                            {currentTurnTeamName}
                                        </span>{' '}
                                        di chiamare un{' '}
                                        <span className="text-white font-bold">
                                            {roleDisplay}
                                        </span>.
                                    </span>
                                )}
                            </p>

                            {canNominate && (myRoleCounts[requiredRole] || 0) < ROLE_LIMITS[requiredRole] ? (
                                <button
                                    onClick={() => setIsNominateModalOpen(true)}
                                    className="mt-4 px-6 py-3 bg-primary rounded-xl font-black text-xs uppercase hover:bg-primary-hover transition"
                                >
                                    Chiama {roleDisplay}
                                </button>
                            ) : canNominate ? (
                                <div className="mt-4 space-y-2">
                                    <div className="flex items-center justify-center gap-2 text-xs text-muted">
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        Passaggio turno in corso...
                                    </div>
                                    {/* Fallback manuale: se per qualche motivo l'auto-pass non
                                        va a buon fine (es. rete instabile), resta comunque
                                        possibile passare il turno a mano. */}
                                    <button
                                        onClick={() => handlePassTurn()}
                                        className="px-6 py-3 bg-accent rounded-xl font-black text-xs uppercase hover:brightness-110 transition text-white"
                                    >
                                        Passa il turno
                                    </button>
                                </div>
                            ) : null}

                            {isAdmin && !canNominate && currentTurnTeamId && (
                                <div className="mt-4 pt-4 border-t border-border/50">
                                    <button
                                        onClick={() => {
                                            const confirmed = window.confirm(
                                                `Forzare il passaggio del turno di ${currentTurnTeamName}? Da usare solo se la squadra e' assente/distratta.`
                                            )
                                            if (!confirmed) return
                                            handlePassTurn()
                                        }}
                                        className="px-4 py-2 bg-surface-elevated/60 border border-border/60 rounded-xl font-black text-[10px] uppercase text-muted hover:text-white hover:border-danger/40 transition"
                                    >
                                        Admin: forza passa turno
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                <div className="bg-surface-elevated/40 border border-border/60 rounded-2xl p-5 space-y-4">
                    <h3 className="text-xs font-black uppercase text-muted flex items-center gap-2">
                        <Users className="w-4 h-4" />
                        Partecipanti
                    </h3>

                    {teamsData.map((team) => {
                        const withdrawn = withdrawnTeamIds.has(team.id)
                        const isExpanded = expandedTeamId === team.id
                        const isLoadingRoster = loadingRosterTeamId === team.id
                        const roster = teamRosters[team.id] || []

                        return (
                            <div
                                key={team.id}
                                className={`rounded-xl border overflow-hidden ${withdrawn
                                    ? 'bg-danger/5 border-danger/20 opacity-60'
                                    : team.id === currentTurnTeamId
                                        ? 'bg-accent/10 border-accent/50'
                                        : 'bg-surface-elevated/80 border-border'
                                    }`}
                            >
                                <button
                                    type="button"
                                    onClick={() => toggleTeamRoster(team.id)}
                                    className="w-full p-3 flex justify-between items-center text-left"
                                >
                                    <div className="flex items-center gap-2">
                                        <ChevronDown
                                            className={`w-3.5 h-3.5 text-muted-2 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                                        />
                                        <div>
                                            <span className="font-bold text-xs">{team.name}</span>
                                            {withdrawn && (
                                                <span className="text-[10px] uppercase font-black text-danger block mt-1">
                                                    Ritirata
                                                </span>
                                            )}
                                            {team.id === currentTurnTeamId && (
                                                <span className="text-[10px] uppercase font-black text-accent block mt-1">
                                                    Turno di chiamata
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                    <span className="text-xs font-black text-accent">
                                        {team.budget} CR
                                    </span>
                                </button>

                                {isExpanded && (
                                    <div className="px-3 pb-3 pt-1 border-t border-border/60">
                                        {isLoadingRoster ? (
                                            <div className="flex items-center gap-2 text-xs text-muted-2 py-2">
                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                Caricamento rosa...
                                            </div>
                                        ) : roster.length === 0 ? (
                                            <p className="text-xs text-muted-2 py-2">
                                                Nessun giocatore acquistato finora.
                                            </p>
                                        ) : (
                                            <div className="space-y-1 pt-2">
                                                {ROLE_ORDER.map((role) => {
                                                    const playersForRole = roster.filter((p: any) => p.role === role)
                                                    if (playersForRole.length === 0) return null

                                                    return (
                                                        <div key={role} className="mb-2">
                                                            <span className="text-[10px] uppercase font-black text-muted-2">
                                                                {ROLE_NAMES[role]}
                                                            </span>
                                                            <div className="space-y-1 mt-1">
                                                                {playersForRole.map((p: any) => (
                                                                    <div
                                                                        key={p.player_id}
                                                                        className="flex justify-between items-center text-xs px-2 py-1.5 rounded-lg bg-surface/60"
                                                                    >
                                                                        <span className="text-foreground">{p.player_name}</span>
                                                                        <span className="text-success font-bold">{p.price} CR</span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )
                                                })}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        )
                    })}
                </div>
            </main>

            {/* ===================================================
                MODALE CHIAMATA GIOCATORE
            =================================================== */}
            {isNominateModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
                    <div className="bg-surface border border-border rounded-2xl p-6 max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl">
                        <div className="flex justify-between items-center pb-4 border-b border-border">
                            <h2 className="text-lg font-black uppercase text-white flex items-center gap-2">
                                <Gavel className="w-5 h-5 text-primary" />
                                Chiama un {roleDisplay}
                            </h2>
                            <button
                                onClick={() => setIsNominateModalOpen(false)}
                                className="p-1 hover:bg-surface-elevated rounded-lg text-muted hover:text-white transition"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="py-4 space-y-4 flex-1 overflow-hidden flex flex-col">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div className="relative">
                                    <Search className="w-4 h-4 text-muted absolute left-3 top-3.5" />
                                    <input
                                        type="text"
                                        placeholder="Cerca giocatore..."
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        className="w-full bg-surface-elevated border border-border rounded-xl pl-9 pr-4 py-2.5 text-xs text-white focus:outline-none focus:border-primary"
                                    />
                                </div>

                                <select
                                    value={selectedTeamFilter}
                                    onChange={(e) => setSelectedTeamFilter(e.target.value)}
                                    className="bg-surface-elevated border border-border rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-primary"
                                >
                                    <option value="">Tutte le squadre reali</option>
                                    {availableTeamsList.map((tName) => (
                                        <option key={tName} value={tName}>{tName}</option>
                                    ))}
                                </select>

                                <button
                                    onClick={() => setOnlyTargets(!onlyTargets)}
                                    className={`px-4 py-2.5 rounded-xl border text-xs font-bold uppercase transition flex items-center justify-center gap-2 ${onlyTargets
                                        ? 'bg-accent/20 border-accent text-accent'
                                        : 'bg-surface-elevated border-border text-muted hover:text-white'
                                        }`}
                                >
                                    <Star className="w-3.5 h-3.5" />
                                    Solo obiettivi
                                </button>
                            </div>

                            <div className="flex items-center gap-3 bg-surface-elevated/40 p-3 rounded-xl border border-border/50">
                                <label className="text-xs font-bold uppercase text-muted shrink-0">
                                    Prezzo base (CR):
                                </label>
                                <input
                                    type="number"
                                    min="1"
                                    value={basePriceValue}
                                    onChange={(e) => setBasePriceValue(e.target.value)}
                                    className="w-24 bg-surface border border-border rounded-lg px-3 py-1.5 text-xs text-white font-black text-center focus:outline-none focus:border-primary"
                                />
                            </div>

                            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                                {availablePlayers.length === 0 ? (
                                    <p className="text-center text-muted text-xs py-10">
                                        Nessun giocatore disponibile trovato per questo ruolo.
                                    </p>
                                ) : (
                                    availablePlayers.map((player) => {
                                        const isTarget = targetPlayerIds.has(player.id)
                                        const owner = assignedOwners[String(player.id)]
                                        return (
                                            <div
                                                key={player.id}
                                                className={`flex items-center justify-between p-3 rounded-xl bg-surface-elevated/60 border border-border/60 transition ${owner ? 'opacity-55' : 'hover:border-primary/50'}`}
                                            >
                                                <div className="flex items-center gap-3">
                                                    <div>
                                                        <div className="flex items-center gap-2">
                                                            <span className="font-bold text-sm text-white">{player.name}</span>
                                                            <span className="text-[10px] text-muted bg-surface px-2 py-0.5 rounded border border-border">
                                                                {player.team}
                                                            </span>
                                                            {isTarget && (
                                                                <Star className="w-3.5 h-3.5 text-accent fill-accent" />
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>

                                                <button
                                                    disabled={isSubmitting || !!owner}
                                                    onClick={() => handleNominatePlayer(player.id, player.role)}
                                                    className="px-4 py-2 bg-primary hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg font-black text-xs uppercase transition"
                                                >
                                                    {owner ? `Assegnato a ${owner}` : 'Chiama'}
                                                </button>
                                            </div>
                                        )
                                    })
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ===================================================
                WARNING BUDGET RUOLO
            =================================================== */}
            {isRoleBudgetWarningOpen && pendingBidAmount !== null && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
                    <div className="w-full max-w-md bg-surface border border-danger/30 rounded-2xl shadow-2xl p-6">
                        <div className="flex items-center gap-3 mb-5">
                            <div className="w-11 h-11 rounded-xl bg-danger/15 border border-danger/30 flex items-center justify-center">
                                <Wallet className="w-5 h-5 text-danger" />
                            </div>
                            <div>
                                <h2 className="text-lg font-black text-white uppercase">
                                    Budget ruolo superato
                                </h2>
                                <p className="text-xs text-muted font-bold uppercase">
                                    {ROLE_NAMES[requiredRole]}
                                </p>
                            </div>
                        </div>

                        <div className="bg-surface-elevated/60 border border-border rounded-xl p-4 mb-5 space-y-3">
                            <div className="flex justify-between text-sm">
                                <span className="text-muted">Budget impostato</span>
                                <span className="text-white font-black">{myRoleBudget} CR</span>
                            </div>

                            <div className="flex justify-between text-sm">
                                <span className="text-muted">Già spesi</span>
                                <span className="text-white font-black">{myRoleSpent} CR</span>
                            </div>

                            <div className="flex justify-between text-sm">
                                <span className="text-muted">Nuova offerta</span>
                                <span className="text-accent font-black">{pendingBidAmount} CR</span>
                            </div>

                            <div className="border-t border-border pt-3 flex justify-between">
                                <span className="text-danger-hover font-bold">Superamento</span>
                                <span className="text-danger font-black">+{pendingRoleBudgetExceeded} CR</span>
                            </div>
                        </div>

                        <p className="text-sm text-muted leading-relaxed mb-6">
                            Questa offerta supera il budget che hai impostato per questo ruolo.
                            <br /><br />
                            Il budget per ruolo è indicativo. Vuoi comunque effettuare l'offerta?
                        </p>

                        <div className="flex gap-3">
                            <button
                                type="button"
                                onClick={() => {
                                    setIsRoleBudgetWarningOpen(false)
                                    setPendingBidAmount(null)
                                    setPendingRoleBudgetExceeded(0)
                                }}
                                className="flex-1 py-3 bg-surface-elevated hover:bg-surface-hover border border-border rounded-xl font-black text-xs uppercase transition"
                            >
                                Annulla
                            </button>

                            <button
                                type="button"
                                onClick={confirmRoleBudgetBid}
                                className="flex-1 py-3 bg-danger hover:bg-danger-hover rounded-xl font-black text-xs uppercase transition"
                            >
                                Fai comunque l'offerta
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ===================================================
                MODALE ASSEGNAZIONE / CONGRATULAZIONI
            =================================================== */}
            {isCongratulationModalOpen && congratulatedPlayer && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
                    <div className="bg-surface border border-border rounded-2xl p-8 max-w-md w-full text-center shadow-2xl space-y-6">
                        <Trophy className="w-12 h-12 text-accent mx-auto animate-bounce" />

                        <div>
                            <h2 className="text-2xl font-black uppercase text-white mb-1">
                                Giocatore Assegnato!
                            </h2>
                            <p className="text-muted text-sm">
                                {congratulatedPlayer.isMyTeam
                                    ? "Complimenti! È entrato nella tua rosa."
                                    : `Assegnato alla squadra ${congratulatedPlayer.teamName}`}
                            </p>
                        </div>

                        <div className="bg-surface-elevated/80 rounded-xl p-4 border border-border/50 text-left space-y-2">
                            <div className="text-xl font-black text-white">
                                {congratulatedPlayer.name}
                            </div>
                            <div className="flex justify-between items-center pt-2 border-t border-border/50 text-sm">
                                <span className="text-muted">Prezzo di chiusura</span>
                                <span className="font-black text-accent">{congratulatedPlayer.price} CR</span>
                            </div>
                        </div>

                        {gkSlotOffer && congratulatedPlayer.isMyTeam && congratulatedPlayer.role === 'P' && (
                            <div className="bg-primary/10 border border-primary/30 rounded-xl p-4 text-left space-y-3">
                                <div className="text-xs font-black uppercase text-primary">
                                    Offerta Portiere Extra ({gkSlotOffer.freeSlots} slot liberi)
                                </div>
                                <p className="text-xs text-muted">
                                    Vuoi acquistare un altro portiere della stessa squadra reale ({gkSlotOffer.realTeam}) per 1 CR?
                                </p>
                                <div className="space-y-2 max-h-32 overflow-y-auto">
                                    {gkSlotOffer.players.map((gk) => (
                                        <div key={gk.id} className="flex justify-between items-center text-xs bg-surface/60 p-2 rounded-lg">
                                            <span className="text-white font-semibold">{gk.name}</span>
                                            <button
                                                disabled={isBuyingExtraGK}
                                                onClick={() => buyExtraGK(gk)}
                                                className="px-3 py-1 bg-primary hover:bg-primary-hover text-white rounded font-bold uppercase transition"
                                            >
                                                {isBuyingExtraGK ? 'Acquisto...' : 'Prendi (1 CR)'}
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        <button
                            onClick={() => {
                                setIsCongratulationModalOpen(false)
                                setCongratulatedPlayer(null)
                                setGkSlotOffer(null)
                            }}
                            className="w-full py-3 bg-primary hover:bg-primary-hover text-white rounded-xl font-black text-xs uppercase tracking-wider transition"
                        >
                            Chiudi
                        </button>
                    </div>
                </div>
            )}
        </div>
    )
}