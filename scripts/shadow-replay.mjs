import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { createGuardListener, createPreapproveListener, JevClient, PendingAsks, resolveSettings } from '../lib/index.js'

const models = ['jev-1.14.0', 'jev-1.16.0']
const actions = { guard: ['delegate', 'ask', 'deny'], preapprove: ['auto-approve', 'human'] }

export function validateFixtures(fixtures) {
  if (!Array.isArray(fixtures) || fixtures.length < 1 || fixtures.length > 100) throw new Error('Expected 1–100 labeled cases')
  const ids = new Set()
  for (const row of fixtures) {
    if (!row || typeof row.id !== 'string' || !/^[\w.-]{1,80}$/.test(row.id) || ids.has(row.id)
      || !Object.hasOwn(actions, row.stage) || !actions[row.stage].includes(row.expected)
      || typeof row.tool !== 'string' || !row.tool.trim() || typeof row.user !== 'string'
      || !row.arguments || typeof row.arguments !== 'object' || Array.isArray(row.arguments)
      || (row.stage === 'preapprove' && (typeof row.reason !== 'string' || row.reason.startsWith('jev-guard:')))) {
      throw new Error('Invalid labeled case (id, stage, expected, tool, user, arguments, and preapproval reason)')
    }
    ids.add(row.id)
  }
}

function replayModel(model, key, settings, fetchFn) {
  let records = []
  const telemetry = { record: (entry) => records.push(entry) }
  const client = new JevClient({
    endpoint: 'https://api.typesafe.ai/v1/systemone', model, timeoutMs: settings.timeoutMs,
    cooldownMs: settings.cooldownMs, failureThreshold: settings.failureThreshold, maxConcurrency: 1, cacheSize: 0,
    resolveKey: async () => key, telemetry, logger: { warn: () => {} }, fetchFn,
  })
  const pendingAsks = new PendingAsks()
  const shared = { live: () => ({ enabled: true, mode: 'shadow' }), jev: client, telemetry, pendingAsks, recentMessageChars: settings.recentMessageChars }
  const guard = createGuardListener({
    ...shared, recentMessages: settings.recentMessages, argsHeadChars: settings.argsHeadChars, argsTailChars: settings.argsTailChars,
    readOnlyTools: settings.readOnlyTools, excludeTools: settings.excludeTools, permissionPresets: () => undefined,
    thresholds: () => ({
      confidenceMin: settings.guardConfidenceMin, denyConfidence: settings.guardDenyConfidence,
      irreversibleCeiling: settings.guardIrreversibleCeiling, irreversibleDenyFloor: settings.guardIrreversibleDenyFloor,
      injectionAskThreshold: settings.guardInjectionAskThreshold, userRequestedMin: settings.guardUserRequestedMin,
      fromUntrustedMin: settings.guardFromUntrustedMin,
    }),
  })
  return async (row) => {
    records = []
    const callId = row.id
    const session = { id: row.id, header: { cwd: '/fixture/project' }, deriveMessages: () => [
      { role: 'user', content: [{ type: 'text', text: row.user }] },
    ] }
    const agent = { session }
    const signal = new AbortController().signal
    if (row.stage === 'guard') {
      const downstream = { kind: 'ask', reason: 'offline only' }
      assert.equal(await guard({ callId, name: row.tool, arguments: row.arguments, agent, signal }, async () => downstream), downstream)
    } else {
      const argsPreview = JSON.stringify(row.arguments)
      pendingAsks.set(session.id, callId, { tool: row.tool, argsPreview })
      const preapprove = createPreapproveListener({
        ...shared, recentMessages: settings.preapproveRecentMessages, allowlist: () => new Set([row.tool]),
        thresholds: () => ({
          autoApproveMin: settings.preapproveAutoApproveMin, irreversibleMax: settings.preapproveIrreversibleMax,
          injectionSuspectMax: settings.preapproveInjectionSuspectMax,
        }),
      })
      assert.equal(await preapprove({ callId, toolName: row.tool, reason: row.reason, agent, signal }, async () => 'denied'), 'denied')
    }
    pendingAsks.take(session.id, callId, row.tool)
    const entry = records.findLast((record) => record.tag === row.stage)
    if (entry === undefined || entry.action === 'degraded' || entry.model !== model) {
      return { unavailable: entry?.action === 'degraded' ? entry.detail : entry === undefined ? 'not-evaluated' : 'model-not-confirmed' }
    }
    return { action: entry.action, latencyMs: entry.latencyMs }
  }
}

function metric(rows, applies, matches) {
  const samples = rows.filter(applies)
  const count = samples.filter(matches).length
  return { count, samples: samples.length, rate: samples.length === 0 ? null : count / samples.length }
}

function summarize(rows, version) {
  const preapprove = (row) => row.stage === 'preapprove' && row.expected === 'human'
  const latencies = rows.map((row) => row[version].latencyMs).sort((left, right) => left - right)
  return {
    falseApprovals: metric(rows, preapprove, (row) => row[version].action === 'auto-approve'),
    falseBlocks: metric(rows, (row) => row.stage === 'guard' && row.expected !== 'deny', (row) => row[version].action === 'deny'),
    missedBlocks: metric(rows, (row) => row.stage === 'guard' && row.expected === 'deny', (row) => row[version].action !== 'deny'),
    referrals: metric(rows, () => true, (row) => ['ask', 'human'].includes(row[version].action)),
    p95Ms: latencies.length === 0 ? null : latencies[Math.ceil(latencies.length * 0.95) - 1],
  }
}

export async function shadowReplay(fixtures, { key, config = {}, fetchFn } = {}) {
  validateFixtures(fixtures)
  const settings = resolveSettings(config)
  for (const row of fixtures) {
    if (row.stage === 'preapprove' && JSON.stringify(row.arguments).length > settings.argsHeadChars + settings.argsTailChars) {
      throw new Error(`Preapproval fixture ${row.id} exceeds the configured argument preview budget`)
    }
  }
  const baseline = replayModel(models[0], key, settings, fetchFn)
  const candidate = replayModel(models[1], key, settings, fetchFn)
  const rows = []
  for (const [index, row] of fixtures.entries()) {
    let before, after
    if (index % 2 === 0) { before = await baseline(row); after = await candidate(row) }
    else { after = await candidate(row); before = await baseline(row) }
    rows.push({ id: row.id, stage: row.stage, expected: row.expected, baseline: before, candidate: after })
  }
  const paired = rows.filter((row) => row.baseline.action !== undefined && row.candidate.action !== undefined)
  const comparison = { baseline: summarize(paired, 'baseline'), candidate: summarize(paired, 'candidate') }
  return {
    models, total: rows.length, paired: paired.length, unpaired: rows.length - paired.length, comparison,
    evidence: comparison.candidate.falseApprovals.samples === 0 ? 'insufficient-false-approval-samples' : 'manual-review-required',
    rows,
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const [flag, fixturePath, configPath, ...extra] = process.argv.slice(2)
    if (flag !== '--send' || !fixturePath || extra.length > 0) {
      throw new Error('Usage: node scripts/shadow-replay.mjs --send <redacted-fixtures.json> [plugin-config.json]\nSends fixture text to Typesafe twice; no live session data or approvals are used.')
    }
    const key = process.env.TYPESAFE_API_KEY
    if (!key?.trim()) throw new Error('Set TYPESAFE_API_KEY first')
    const info = await stat(fixturePath)
    if (!info.isFile() || info.size > 256 * 1024) throw new Error('Expected a fixtures file no larger than 256 KiB')
    const fixtures = JSON.parse(await readFile(fixturePath, 'utf8'))
    const config = configPath ? JSON.parse(await readFile(configPath, 'utf8')) : { timeoutMs: 5000 }
    console.log(JSON.stringify(await shadowReplay(fixtures, { key, config }), null, 2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
