import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [hostPrefix] = process.argv.slice(2)
if (!hostPrefix) throw new Error('Usage: node scripts/host-compat.mjs <npm-prefix-with-dsh-and-packed-plugin-installed>')
const fromHost = createRequire(join(resolve(hostPrefix), 'package.json'))
const hostManifest = fromHost.resolve('@deepseek-ai/dsh/package.json')
const fromDsh = createRequire(hostManifest)
const loadHost = (name) => import(pathToFileURL(fromDsh.resolve(name)).href)
const { version } = fromHost(hostManifest)
assert.ok(['0.2.2-rc.3', '0.3.0-rc.4', '0.4.0-rc.1'].includes(version))
const { Context } = await loadHost('@deepseek-ai/cordis')
const { evaluatePluginCompatibility } = await loadHost('@deepseek-ai/dsh-app-boot')
const { Loader } = await loadHost('@deepseek-ai/cordis-plugin-loader')
const hostBash = await loadHost('@deepseek-ai/dsh-tool-bash')
const { load, DEFAULT_SCHEMA, Type } = fromDsh('js-yaml')
const dumpSchema = DEFAULT_SCHEMA.extend(new Type('tag:yaml.org,2002:js', { kind: 'scalar' }))
const home = await mkdtemp(join(resolve(hostPrefix), '.jev-compat-'))
const profile = join(home, 'profiles', 'jev-compat')
const env = { ...process.env, DSH_HOME: home, AGENTS_HOME: join(home, 'agents') }
const cli = join(resolve(hostPrefix), 'node_modules', '.bin', 'dsh')
const dump = (...args) => load(execFileSync(cli, ['--profile', 'jev-compat', ...args, '--dump-config'], { env, encoding: 'utf8', timeout: 30_000 }), { schema: dumpSchema })
const stockId = 'session-reference'
const bundle = 'dsh-jev-interceptor'
const find = (rows, id) => rows.find((row) => row.id === id)

try {
  const original = find(dump('--from-default-profile', 'web'), stockId)
  assert.ok(original && !original.disabled)
  const manifestFile = join(profile, 'package.json')
  const manifest = JSON.parse(await readFile(manifestFile, 'utf8'))
  const bundleList = manifest.dsh.profile.bundles
  const pkg = fromHost(`${bundle}/package.json`)
  assert.equal(pkg.name, bundle)
  if (evaluatePluginCompatibility !== undefined) {
    assert.equal(evaluatePluginCompatibility(pkg, {}, version), undefined)
    if (version === '0.4.0-rc.1') {
      const oldPeers = Object.fromEntries(Object.entries(pkg.peerDependencies).map(([name, range]) => [
        name, range.replace(' || 0.4.0-rc.1', ''),
      ]))
      const oldIssue = evaluatePluginCompatibility({ ...pkg, version: '0.12.0', peerDependencies: oldPeers }, {}, version)
      assert.ok(oldIssue?.requirements['@deepseek-ai/dsh-llm'], '0.12.0 must reproduce the reported compatibility rejection')
    }
  }
  manifest.dependencies[bundle] = pkg.version
  bundleList.push(bundle)
  await writeFile(manifestFile, JSON.stringify(manifest))
  const enabled = dump()
  assert.ok(find(enabled, stockId)?.disabled)
  assert.equal(find(enabled, 'jev-session-reference')?.name, `${bundle}/session-reference`)
  assert.equal(find(enabled, 'jev-interceptor')?.name, bundle)

  const fromProfile = createRequire(manifestFile)
  const interceptor = await import(pathToFileURL(fromProfile.resolve(bundle)).href)
  const { default: resolver } = await import(pathToFileURL(fromProfile.resolve(`${bundle}/session-reference`)).href)
  const { SessionReferenceResolver } = await loadHost('@deepseek-ai/dsh-session-reference')
  assert.equal(Object.getPrototypeOf(resolver), SessionReferenceResolver, 'use the host session resolver')
  assert.deepEqual(resolver.inject, SessionReferenceResolver.inject, 'preserve host service dependencies')
  assert.ok(fromProfile.resolve(`${bundle}/client`))

  const originalFetch = globalThis.fetch
  const endpoint = 'https://compat.invalid/systemone'
  let bash
  let executions = 0
  hostBash.apply({
    inject: () => {},
    tools: { register: (tool) => { bash = tool } },
    systemPrompt: { section: () => {}, getSectionOrder: () => 0 },
    workingDirectory: { ensure: async () => home },
    shellEnv: { collect: () => ({}) },
    shell: {
      resolve: (request) => request,
      execute: async (spec) => {
        assert.equal(spec.command, 'printf jev-compat')
        executions += 1
        return {
          result: async () => ({
            exitCode: 0, aborted: false, timedOut: false, signal: null, timeoutMs: 1000,
            stdout: { text: 'jev-compat', truncated: false }, stderr: { text: '', truncated: false },
          }),
        }
      },
    },
  }, { enableRunInBackground: false })
  assert.equal(bash?.name, 'bash')
  let risk = 'high'
  let requests = 0
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), endpoint)
    const body = JSON.parse(init.body)
    const presented = JSON.parse(body.state.args_preview)
    assert.equal(presented.command, 'printf jev-compat')
    assert.equal(Object.hasOwn(presented, 'description'), version === '0.2.2-rc.3')
    requests += 1
    return Response.json({ model: body.model, answers: Object.fromEntries(Object.entries(body.questions).map(([id, question]) => [
      id, question.type === 'choice' ? { type: 'choice', choice: risk, confidence: 0.99, probabilities: { [risk]: 0.99 } }
        : { type: 'noul', noul: id === 'irreversible' && risk === 'high' ? 0.99 : 0.01 },
    ])) })
  }
  const guard = async (mode, downstream) => {
    const ctx = new Context()
    try {
      await ctx.plugin(Loader)
      ctx.loader.builtins['jev-interceptor'] = interceptor
      await ctx.loader.root.update([{
        id: 'jev-interceptor', name: 'cordis:jev-interceptor',
        config: { enabled: true, mode, telemetryDir: home, provider: 'custom', endpoint, model: 'fixture', apiKey: 'fixture-key' },
      }])
      await ctx.loader.await()
      const args = { command: 'printf jev-compat', ...(version === '0.2.2-rc.3' ? { description: 'Print fixture text' } : {}) }
      const execution = {
        name: 'bash', callId: mode, arguments: args, signal: new AbortController().signal,
        agent: { session: { id: 'compat', header: { cwd: home }, deriveMessages: () => [] } },
      }
      ctx.on('tools/pre-execute', async () => {
        if (downstream.kind === 'allow') assert.equal((await bash.execute(args, execution)).stdout.text, 'jev-compat')
        return downstream
      })
      return await ctx.waterfall('tools/pre-execute', execution, async () => ({ kind: 'allow' }))
    } finally {
      await ctx.fiber.dispose()
    }
  }
  try {
    assert.deepEqual(await guard('shadow', { kind: 'allow' }), { kind: 'allow' })
    assert.equal((await guard('enforce', { kind: 'allow' })).kind, 'deny')
    risk = 'low'
    const veto = { kind: 'deny', reason: 'native deny' }
    assert.deepEqual(await guard('enforce', veto), veto)
    assert.equal(requests, 3)
    assert.equal(executions, 1)
  } finally {
    globalThis.fetch = originalFetch
  }

  assert.equal(bundleList.pop(), bundle)
  await writeFile(manifestFile, JSON.stringify(manifest))
  const disabled = dump()
  assert.deepEqual(find(disabled, stockId), original)
  assert.equal(find(disabled, 'jev-session-reference'), undefined)
  console.log(`DSH ${version}: packed imports, profile restoration and tool guard passed`)
} finally {
  await rm(home, { recursive: true, force: true })
}
