import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { JevClient, type ClassifyCall } from '../src/jev.js'
import { Telemetry } from '../src/telemetry.js'

function okBody(question = 'is_urgent', model = 'jev-1.13.0'): Response {
  return new Response(JSON.stringify({
    model,
    answers: { [question]: { type: 'noul', noul: 0.95 } },
    usage: { input_tokens: 300, output_tokens: 20 },
  }), { status: 200 })
}

async function makeClient(fetchFn: typeof fetch, options?: { endpoint?: string; now?: () => number }): Promise<{ client: JevClient; dir: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-jev-test-'))
  const telemetry = new Telemetry(dir)
  const client = new JevClient({
    endpoint: 'https://api.typesafe.ai/v1/systemone',
    model: 'jev-latest',
    timeoutMs: 1500,
    cooldownMs: 60_000,
    failureThreshold: 2,
    maxConcurrency: 4,
    cacheSize: 512,
    resolveKey: async () => 'test-key',
    telemetry,
    logger: { warn: () => {} },
    fetchFn,
    ...options,
  })
  return { client, dir }
}

const call: ClassifyCall = { tag: 'guard', mode: 'enforce', tool: 'bash', state: { a: 1 }, questions: { is_urgent: { type: 'noul', instructions: 'urgent?' } } }

describe('JevClient', () => {
  it('returns parsed answers with usage and estimated cost', async () => {
    const { client } = await makeClient(async () => okBody())
    const result = await client.classify(call)
    expect(result?.answers['is_urgent']).toEqual({ type: 'noul', noul: 0.95 })
    expect(result?.model).toBe('jev-1.13.0')
    expect(result?.inputTokens).toBe(300)
    expect(result?.costUsd).toBeCloseTo(300 / 1_000_000 * 0.042, 10)
    expect(result?.costSource).toBe('estimated')
  })

  it('uses the UTC introductory window only for direct Jev 1.16, and preserves reported zero', async () => {
    const model = 'jev-1.16.0'
    const before = await makeClient(async () => okBody('is_urgent', model), { now: () => Date.UTC(2026, 11, 31, 23, 59, 59) })
    const after = await makeClient(async () => okBody('is_urgent', model), { now: () => Date.UTC(2027, 0, 1) })
    const previousModel = await makeClient(async () => okBody('is_urgent', 'jev-1.14.0'), { now: () => Date.UTC(2026, 11, 31) })
    const proxy = await makeClient(async () => okBody('is_urgent', model), { endpoint: 'https://example.test/systemone' })
    expect((await before.client.classify(call))?.costUsd).toBeCloseTo(300 / 1_000_000 * 0.021, 10)
    expect((await after.client.classify(call))?.costUsd).toBeCloseTo(300 / 1_000_000 * 0.042, 10)
    expect((await previousModel.client.classify(call))?.costUsd).toBeCloseTo(300 / 1_000_000 * 0.042, 10)
    expect(await proxy.client.classify(call)).toMatchObject({ costUsd: undefined, costSource: 'unknown' })
    const free = await makeClient(async () => {
      const payload = await okBody('is_urgent', model).json() as Record<string, unknown>
      return Response.json({ ...payload, usage: { input_tokens: 300, cost: 0 } })
    })
    expect(await free.client.classify(call)).toMatchObject({ costUsd: 0, costSource: 'reported' })
  })

  it('serves a repeat decision from cache without a second request', async () => {
    let fetches = 0
    const { client } = await makeClient(async () => {
      fetches += 1
      return okBody()
    })
    await client.classify(call)
    const second = await client.classify(call)
    expect(fetches).toBe(1)
    expect(second?.cached).toBe(true)
    // A hit reuses answers only; usage and latency belong to the billed call.
    expect(second?.inputTokens).toBeUndefined()
    expect(second?.costUsd).toBeUndefined()
    expect(second?.latencyMs).toBe(0)
  })

  it('degrades to null without a key and without counting failures', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-jev-test-'))
    const client = new JevClient({
      endpoint: 'https://example.test/decisions',
      model: 'jev-latest',
      timeoutMs: 1500,
      cooldownMs: 60_000,
      failureThreshold: 1,
      maxConcurrency: 4,
      cacheSize: 512,
      resolveKey: async () => undefined,
      telemetry: new Telemetry(dir),
      logger: { warn: () => {} },
    })
    expect(await client.classify(call)).toBeNull()
  })

  it('retries a 429 once and succeeds', async () => {
    let status = 429
    const { client } = await makeClient(async () => {
      const response = status === 429 ? new Response('rate limited', { status }) : okBody()
      status = 200
      return response
    })
    const result = await client.classify(call)
    expect(result?.answers['is_urgent']?.type).toBe('noul')
  })

  it('opens the cooldown after the failure threshold and degrades instantly', async () => {
    let fetches = 0
    const { client } = await makeClient(async () => {
      fetches += 1
      return new Response('overloaded', { status: 529 })
    })
    expect(await client.classify(call)).toBeNull()
    expect(await client.classify(call)).toBeNull()
    // Each failed classify retried once internally: 2 calls x 2 fetches.
    expect(fetches).toBe(4)
    // Third call degrades from cooldown without touching the provider.
    expect(await client.classify(call)).toBeNull()
    expect(fetches).toBe(4)
  })

  it('degrades on a malformed body', async () => {
    const { client } = await makeClient(async () => new Response('{"answers": 42}', { status: 200 }))
    expect(await client.classify(call)).toBeNull()
  })

  it('rejects a valid typed response to the wrong question', async () => {
    const { client } = await makeClient(async () => okBody('other'))
    expect(await client.classify(call)).toBeNull()
    expect(await client.ping()).toMatchObject({ ok: false, error: 'invalid-response' })
  })

  it('throttles repeated same-reason degrade telemetry to one row per minute', async () => {
    const entries: { action: import('../src/telemetry.js').DecisionAction; detail?: string }[] = []
    const telemetry = { record: (entry: { action: import('../src/telemetry.js').DecisionAction; detail?: string }) => { entries.push(entry) } }
    let t = 0
    const client = new JevClient({
      endpoint: 'https://example.test/decisions',
      model: 'jev-latest',
      timeoutMs: 1500,
      cooldownMs: 60_000,
      failureThreshold: 3,
      maxConcurrency: 4,
      cacheSize: 16,
      resolveKey: async () => undefined,
      telemetry: telemetry as never,
      logger: { warn: () => {} },
      now: () => t,
    })
    // Five no-key calls in the same minute: one telemetry row.
    for (let i = 0; i < 5; i++) await client.classify(call)
    expect(entries.filter(entry => entry.action === 'degraded')).toHaveLength(1)
    // An hour later (clock jumps): the heartbeat row lands again.
    t = 3_600_000
    await client.classify(call)
    expect(entries.filter(entry => entry.action === 'degraded')).toHaveLength(2)
  })

  it('records degraded entries in telemetry', async () => {
    const { client, dir } = await makeClient(async () => new Response('nope', { status: 500 }))
    await client.classify(call)
    await new Promise((resolve) => setTimeout(resolve, 50))
    const raw = await readFile(join(dir, 'telemetry.jsonl'), 'utf8')
    const entries = raw.trim().split('\n').map((line) => JSON.parse(line) as { action: string; detail?: string })
    expect(entries.at(-1)?.action).toBe('degraded')
    expect(entries.at(-1)?.detail).toBe('http-error')
  })
})

describe('ping', () => {
  it('checks each requested primitive without treating a partial response as a network error', async () => {
    const { client } = await makeClient(async () => Response.json({
      model: 'jev-1.14.0',
      answers: {
        ping: { type: 'noul', noul: 0.99 },
        probe_choice: { type: 'choice', choice: 'ready', confidence: 0.8, probabilities: { ready: 0.9, waiting: 0.1 } },
        probe_score: { type: 'score', score: 3, confidence: 0.9 },
      },
    }))
    expect(await client.ping({ checkProtocol: true })).toMatchObject({
      ok: true, error: 'protocol-incomplete', checks: { noul: true, choice: true, score: false },
    })
    expect(client.reportedModel()).toBe('jev-1.14.0')
  })

  it('requires both guard primitives in a full probe and preserves the legacy noul probe', async () => {
    const { client } = await makeClient(async () => okBody('ping'))
    expect(await client.ping({ checkProtocol: true })).toMatchObject({
      ok: false, error: 'protocol-incomplete', checks: { noul: true, choice: false, score: false },
    })
    expect(client.reportedModel()).toBeUndefined()
    expect(await client.ping()).toMatchObject({ ok: true })
  })

  it('reports success with the provider model', async () => {
    const { client } = await makeClient(async () => okBody('ping'))
    const result = await client.ping()
    expect(result.ok).toBe(true)
    expect(result.model).toBe('jev-1.13.0')
    expect(result.error).toBeUndefined()
  })

  it('maps HTTP status to precise error codes', async () => {
    const auth = await makeClient(async () => new Response('unauthorized', { status: 401 }))
    expect((await auth.client.ping()).error).toBe('auth')
    const missing = await makeClient(async () => new Response('nope', { status: 404 }))
    expect((await missing.client.ping()).error).toBe('not-found')
    const server = await makeClient(async () => new Response('boom', { status: 502 }))
    expect((await server.client.ping()).error).toBe('server')
  })

  it('reports a reachable but rate-limited endpoint', async () => {
    const { client } = await makeClient(async () => new Response('slow down', { status: 429 }))
    const result = await client.ping()
    expect(result.ok).toBe(true)
    expect(result.error).toBe('rate-limited')
  })

  it('distinguishes network failure from malformed payloads', async () => {
    const net = await makeClient(async () => { throw new Error('ECONNREFUSED') })
    expect((await net.client.ping()).error).toBe('network')
    const bad = await makeClient(async () => new Response('{"answers": 42}', { status: 200 }))
    expect((await bad.client.ping()).error).toBe('invalid-response')
  })

  it('prefers the draft-key override over the configured key', async () => {
    let seenAuthorization = ''
    const { client } = await makeClient(async (_input, init) => {
      seenAuthorization = String((init?.headers as Record<string, string>)['authorization'])
      return okBody('ping')
    })
    const result = await client.ping({ apiKeyOverride: 'draft-key-12345' })
    expect(result.ok).toBe(true)
    expect(seenAuthorization).toBe('Bearer draft-key-12345')
  })

  it('expires alias decisions when the active key observes a new version', async () => {
    let version = 'jev-1.13.0'
    const { client } = await makeClient(async (_input, init) => {
      const request = JSON.parse(String(init?.body)) as { questions: Record<string, unknown> }
      return okBody(Object.hasOwn(request.questions, 'ping') ? 'ping' : 'is_urgent', version)
    })
    expect(await client.classify(call)).toMatchObject({ model: version, modelReported: true, cached: false })
    expect(await client.classify(call)).toMatchObject({ cached: true })

    version = 'jev-1.14.0'
    expect(await client.ping({ apiKeyOverride: 'draft-key-12345' })).toMatchObject({ ok: true, model: version })
    expect(client.reportedModel()).toBe('jev-1.13.0')
    expect(await client.classify(call)).toMatchObject({ model: 'jev-1.13.0', cached: true })

    expect(await client.ping()).toMatchObject({ ok: true, model: version })
    expect(client.reportedModel()).toBe(version)
    expect(await client.classify(call)).toMatchObject({ model: version, cached: false })
  })

  it('reports no-key without touching the network', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-jev-test-'))
    const client = new JevClient({
      endpoint: 'https://example.test/decisions',
      model: 'jev-latest',
      timeoutMs: 1500,
      cooldownMs: 60_000,
      failureThreshold: 1,
      maxConcurrency: 4,
      cacheSize: 16,
      resolveKey: async () => undefined,
      telemetry: new Telemetry(dir),
      logger: { warn: () => {} },
    })
    expect(await client.ping()).toEqual({ ok: false, latencyMs: 0, error: 'no-key' })
  })
})

describe('live connection', () => {
  it('drops previous answers and retains spend across route changes', async () => {
    const requests: string[] = []
    const { client } = await makeClient(async (input) => {
      requests.push(String(input))
      return okBody()
    })
    expect((await client.classify(call))?.cached).toBe(false)
    expect((await client.classify(call))?.cached).toBe(true)
    const firstSpend = client.costTodayUsd()
    client.setConnection({
      endpoint: 'https://api.typesafe.ai/v1/systemone/',
      model: 'jev-latest',
      timeoutMs: 1500,
      resolveKey: async () => 'another-test-key',
    })
    expect((await client.classify(call))?.cached).toBe(false)
    expect(client.costTodayUsd()).toBeCloseTo(firstSpend * 2)
    expect(requests).toEqual(['https://api.typesafe.ai/v1/systemone', 'https://api.typesafe.ai/v1/systemone/'])
  })

  it('discards an old in-flight answer after switching connections', async () => {
    let release!: () => void
    const paused = new Promise<void>(resolve => { release = resolve })
    let started!: () => void
    const inFlight = new Promise<void>(resolve => { started = resolve })
    const { client } = await makeClient(async () => {
      started()
      await paused
      return okBody()
    })
    const original = client.classify(call)
    await inFlight
    client.setConnection(undefined)
    release()
    expect(await original).toBeNull()
    expect(await client.ping()).toMatchObject({ ok: false, error: 'invalid-connection' })
    expect(client.costTodayUsd()).toBeGreaterThan(0)
  })
})

describe('daily cost limit', () => {
  const costly = (): Response => new Response(JSON.stringify({
    model: 'jev-1.13.0',
    answers: { is_urgent: { type: 'noul', noul: 0.95 } },
    usage: { input_tokens: 1000, cost: 0.0002 },
  }), { status: 200 })

  async function limitedClient(now?: () => number): Promise<{ client: JevClient; dir: string }> {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-jev-test-'))
    const client = new JevClient({
      endpoint: 'https://example.test/decisions',
      model: 'jev-latest',
      timeoutMs: 1500,
      cooldownMs: 60_000,
      failureThreshold: 2,
      maxConcurrency: 4,
      cacheSize: 512,
      dailyCostLimitUsd: (): number => 0.0005,
      resolveKey: async () => 'test-key',
      telemetry: new Telemetry(dir),
      logger: { warn: () => {} },
      fetchFn: async () => costly(),
      ...(now === undefined ? {} : { now }),
    })
    return { client, dir }
  }

  // 每次唯一 state：绕过 LRU 决策缓存（缓存命中不计费，测不出限额）。
  let seq = 0
  const uniqueCall = () => ({ ...call, state: { ...call.state as object, seq: seq += 1 } })

  it('degrades to cost-limit once the day budget is spent, and reports spend', async () => {
    const { client } = await limitedClient()
    expect((await client.classify(uniqueCall()))?.costUsd).toBeCloseTo(0.0002, 10)
    expect((await client.classify(uniqueCall()))?.costUsd).toBeCloseTo(0.0002, 10)
    expect(client.costTodayUsd()).toBeCloseTo(0.0004, 10)
    // 第三次：0.0004 < 0.0005 仍可调用，累计到 0.0006 超限。
    expect((await client.classify(uniqueCall()))?.costUsd).toBeCloseTo(0.0002, 10)
    expect(await client.classify(uniqueCall())).toBeNull()
    expect(client.costTodayUsd()).toBeCloseTo(0.0006, 10)
  })

  it('resets the spend at the local-day boundary', async () => {
    let t = Date.parse('2026-10-28T23:50:00')
    const { client } = await limitedClient(() => t)
    // 三次累计 0.0006 超过 0.0005：第四次降级。
    expect((await client.classify(uniqueCall()))).not.toBeNull()
    expect((await client.classify(uniqueCall()))).not.toBeNull()
    expect((await client.classify(uniqueCall()))).not.toBeNull()
    expect(await client.classify(uniqueCall())).toBeNull()
    // 跨天：限额恢复。
    t = Date.parse('2026-10-29T00:10:00')
    expect((await client.classify(uniqueCall()))).not.toBeNull()
    expect(client.costTodayUsd()).toBeCloseTo(0.0002, 10)
  })

  it('zero (default) means unlimited', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-jev-test-'))
    const client = new JevClient({
      endpoint: 'https://example.test/decisions',
      model: 'jev-latest',
      timeoutMs: 1500,
      cooldownMs: 60_000,
      failureThreshold: 2,
      maxConcurrency: 4,
      cacheSize: 512,
      resolveKey: async () => 'test-key',
      telemetry: new Telemetry(dir),
      logger: { warn: () => {} },
      fetchFn: async () => costly(),
    })
    for (let i = 0; i < 6; i++) expect((await client.classify(call))).not.toBeNull()
  })
})
