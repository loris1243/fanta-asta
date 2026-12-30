import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

function loadTypescript(source, context = {}) {
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const exports = {}
  vm.runInNewContext(js, { exports, ...context })
  return exports
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const { calculateReleaseRefund, areReleaseRefundSettingsValid } = loadTypescript(
  fs.readFileSync(path.join(root, 'src', 'lib', 'releaseRefund.ts'), 'utf8')
)

const settings = {
  release_in_list_percentage: 50,
  release_in_list_rounding: 'floor',
  release_in_list_minimum: 1,
  release_out_list_percentage: 50,
  release_out_list_rounding: 'floor',
  release_out_list_minimum: 1,
}

test('repair refund rounds down and applies the minimum for both statuses', () => {
  for (const isOut of [false, true]) {
    assert.equal(calculateReleaseRefund(25, isOut, settings), 12)
    assert.equal(calculateReleaseRefund(1, isOut, settings), 1)
  }
})

test('repair refund uses the independently configured percentage, rounding and minimum', () => {
  const configured = {
    ...settings,
    release_in_list_percentage: 25,
    release_in_list_rounding: 'ceil',
    release_in_list_minimum: 0,
    release_out_list_percentage: 75,
    release_out_list_rounding: 'nearest',
    release_out_list_minimum: 3,
  }
  assert.equal(calculateReleaseRefund(5, false, configured), 2)
  assert.equal(calculateReleaseRefund(2, true, configured), 3)
  assert.equal(calculateReleaseRefund(10, true, configured), 8)
  assert.equal(areReleaseRefundSettingsValid(configured), true)
  assert.equal(areReleaseRefundSettingsValid({ ...configured, release_in_list_percentage: 101 }), false)
  assert.equal(areReleaseRefundSettingsValid({ ...configured, release_out_list_rounding: 'invalid' }), false)
})

test('release action requires the right replacement before calling the database', async () => {
  const source = fs.readFileSync(path.join(root, 'src', 'app', 'actions', 'admin.ts'), 'utf8')
  const start = source.indexOf('export async function releasePlayer(')
  const end = source.indexOf('\nexport async function importTeamRoster(', start)
  assert.ok(start >= 0 && end > start)
  const calls = []
  const { releasePlayer } = loadTypescript(source.slice(start, end), {
    requireAdmin: async () => ({ ok: true }),
    supabaseAdmin: {
      rpc: async (name, args) => {
        calls.push({ name, args })
        return { data: { refundAmount: 12 }, error: null }
      },
    },
    revalidatePath: () => {},
    console,
  })

  assert.equal((await releasePlayer('record', 'ordinary')).success, false)
  assert.equal((await releasePlayer('record', 'repair', 'replacement')).success, false)
  assert.equal(calls.length, 0)
  assert.equal((await releasePlayer('record', 'ordinary', 'replacement')).success, true)
  assert.equal(calls[0].args.p_release_type, 'ordinary')
  assert.equal(calls[0].args.p_replacement_id, 'replacement')
  assert.equal((await releasePlayer('record', 'repair')).refundAmount, 12)
  assert.equal(calls[1].args.p_replacement_id, null)
})

test('only the owner can mark a roster player for release', async () => {
  const source = fs.readFileSync(path.join(root, 'src', 'app', 'actions', 'users.ts'), 'utf8')
  const start = source.indexOf('export async function setRosterPlayerToRelease(')
  const end = source.indexOf('\n// 3. Elimina un utente', start)
  assert.ok(start >= 0 && end > start)

  let user = null
  let ownsTeam = false
  let updatedValues
  let databaseCalls = 0
  const supabaseAdmin = {
    from(table) {
      databaseCalls++
      let updated = false
      const builder = {
        select() { return builder },
        update(values) {
          updated = true
          updatedValues = values
          return builder
        },
        eq() { return builder },
        async maybeSingle() {
          if (table === 'league_teams') {
            return { data: ownsTeam ? { id: 'team' } : null, error: null }
          }
          return {
            data: updated ? { id: 'roster-player' } : { id: 'roster-player', team_id: 'team' },
            error: null,
          }
        },
      }
      return builder
    },
  }
  const { setRosterPlayerToRelease } = loadTypescript(
    source.slice(start, end),
    {
      createServerSupabaseClient: async () => ({
        auth: { getUser: async () => ({ data: { user }, error: null }) },
      }),
      supabaseAdmin,
      revalidatePath: () => {},
      console,
    }
  )

  assert.equal((await setRosterPlayerToRelease('roster-player', true)).success, false)
  assert.equal(databaseCalls, 0)

  user = { id: 'owner' }
  assert.equal((await setRosterPlayerToRelease('roster-player', true)).success, false)
  assert.equal(updatedValues, undefined)

  ownsTeam = true
  assert.equal((await setRosterPlayerToRelease('roster-player', true)).success, true)
  assert.equal(updatedValues.to_release, true)
})

test('roster import preserves the release flag for players already on that team', async () => {
  const source = fs.readFileSync(path.join(root, 'src', 'app', 'actions', 'admin.ts'), 'utf8')
  const start = source.indexOf('export async function importTeamRoster(')
  const end = source.indexOf('\nexport async function startNewSeason(', start)
  assert.ok(start >= 0 && end > start)

  const callsByTable = new Map()
  let insertedRoster
  const supabaseAdmin = {
    from(table) {
      const callIndex = callsByTable.get(table) || 0
      callsByTable.set(table, callIndex + 1)
      let operation = 'select'
      const builder = {
        select() { operation = 'select'; return builder },
        eq() { return builder },
        in() { return builder },
        limit() { return builder },
        delete() { operation = 'delete'; return builder },
        insert(rows) {
          operation = 'insert'
          if (table === 'league_team_players') insertedRoster = rows
          return builder
        },
        update() { operation = 'update'; return builder },
        async single() {
          return { data: { budget: 50 }, error: null }
        },
        async maybeSingle() {
          return { data: { initial_budget: 50 }, error: null }
        },
        then(resolve, reject) {
          let data = null
          if (table === 'players') {
            data = [{ id: 1, name: 'Pippo', team: 'Club', role: 'A', is_out: false }]
          } else if (table === 'league_team_players' && callIndex === 0) {
            data = [{ player_id: 1, price: 2, player_name: 'Pippo', role: 'A', to_release: true }]
          } else if (table === 'league_team_players' && callIndex === 1) {
            data = [{ player_id: 1, team_id: 'team-1' }]
          }
          return Promise.resolve({ data, error: null }).then(resolve, reject)
        },
      }
      return builder
    },
  }
  const { importTeamRoster } = loadTypescript(source.slice(start, end), {
    requireAdmin: async () => ({ ok: true }),
    supabaseAdmin,
    console,
  })

  const result = await importTeamRoster('team-1', [
    { name: 'Pippo', team: 'Club', role: 'A', price: 2 },
  ])
  assert.equal(result.success, true)
  assert.equal(insertedRoster[0].to_release, true)
})
