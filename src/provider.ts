/** Connector and credential resolution shared by the two host plugins. */
import type { Context } from '@deepseek-ai/cordis'
import { credentialRef, isCredentialRefName, type CredentialRef } from '@deepseek-ai/dsh-credentials'
import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment'
import { resolveCredentialName, resolveEndpoint, type Config, type JevProvider } from './config.js'
import type { JevConnection } from './jev.js'

interface ProviderRoute {
  readonly endpoint: string
  readonly origin: string
  readonly model: string
}

export type ProviderConnection = ProviderRoute & (
  | { readonly provider: 'local'; readonly apiKey?: never }
  | { readonly provider: Exclude<JevProvider, 'local'>; readonly keyRef: CredentialRef; readonly apiKey?: string }
)

export function providerConnection(config: Pick<Config, 'provider' | 'endpoint' | 'model' | 'apiKeyEnv' | 'apiKey'>): ProviderConnection {
  const provider = config.provider ?? 'typesafe'
  const { endpoint, model } = resolveEndpoint(config)
  const route = { endpoint, model, origin: new URL(endpoint).origin }
  if (provider === 'local') return { ...route, provider }
  const keyName = resolveCredentialName(config)
  if (!isCredentialRefName(keyName)) throw new Error('凭据引用必须是有效的环境变量名。')
  return {
    ...route,
    provider,
    keyRef: credentialRef(keyName),
    apiKey: config.apiKey?.trim() || undefined,
  }
}

export type KeySource = 'config' | 'credentials' | 'env' | 'none' | 'not-required'

export async function providerCredential(ctx: Context, connection: ProviderConnection): Promise<{ key?: string; source: KeySource }> {
  if (connection.provider === 'local') return { source: 'not-required' }
  if (connection.apiKey !== undefined) return { key: connection.apiKey, source: 'config' }
  const credentials = ctx.get('credentials')
  if (credentials !== undefined) {
    // The credential service owns the full lookup when present, including its environment layers.
    const result = await credentials.resolve(connection.keyRef)
    if (!result?.value) return { source: 'none' }
    const source = result.source === 'env' || result.source.endsWith('-env') ? 'env' : 'credentials'
    return { key: result.value, source }
  }
  const key = launchEnvironmentOf(ctx).get(connection.keyRef)?.value
  return key ? { key, source: 'env' } : { source: 'none' }
}

export function toJevConnection(ctx: Context, route: ProviderConnection, timeoutMs: number): JevConnection {
  return {
    endpoint: route.endpoint,
    model: route.model,
    timeoutMs,
    local: route.provider === 'local',
    resolveKey: async () => (await providerCredential(ctx, route)).key,
  }
}
