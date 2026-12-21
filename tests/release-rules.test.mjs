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
