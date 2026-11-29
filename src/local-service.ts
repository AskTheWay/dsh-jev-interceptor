import { request as requestHttp } from 'node:http'
import { request as requestHttps } from 'node:https'
import { Readable } from 'node:stream'
import { resolveLocalEndpoint } from './local-endpoint.js'

interface LocalRequest {
  readonly method: 'GET' | 'POST'
  readonly body?: string
  readonly signal?: AbortSignal
}

/** Direct loopback I/O. A dedicated connection avoids the host's proxy and never follows redirects. */
export async function requestLocal(endpoint: string, options: LocalRequest): Promise<Response> {
  const url = resolveLocalEndpoint(endpoint)
  const request = url.protocol === 'https:' ? requestHttps : requestHttp
  const { method, body, signal } = options
  return new Promise((resolve, reject) => {
    const req = request(url, {
      method,
      signal,
      agent: false,
      ...(body === undefined ? {} : {
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
      }),
    }, (incoming) => {
      const status = incoming.statusCode ?? 500
      if (status < 200 || status > 599) {
        incoming.resume()
        reject(new Error('Invalid HTTP response status'))
        return
      }
      if (status >= 300 || status === 204 || status === 205) {
        incoming.resume()
        resolve(new Response(null, { status }))
        return
      }
      const stream = Readable.toWeb(incoming) as ReadableStream<Uint8Array>
      resolve(new Response(stream, { status }))
    })
    req.once('error', reject)
    req.end(body)
  })
}

export interface LocalModel {
  readonly id: string
  readonly declaredDecisionModel: boolean
}

export type LocalModelResult = { readonly models: readonly LocalModel[] } | { readonly error: string }

/** Read the discovery route on the same loopback origin, using only a GET with no credentials. */
export async function discoverLocalModels(input?: string, signal?: AbortSignal): Promise<LocalModelResult> {
  let endpoint: URL
  try { endpoint = resolveLocalEndpoint(input) } catch { return { error: 'invalid-endpoint' } }
  const timer = AbortSignal.timeout(5_000)
  const requestSignal = signal === undefined ? timer : AbortSignal.any([signal, timer])
  const interrupted = (): string | undefined => signal?.aborted ? 'aborted' : timer.aborted ? 'timeout' : undefined
  let response: Response
  try {
    const modelsUrl = new URL('/v1/models', endpoint)
    response = await requestLocal(modelsUrl.href, { method: 'GET', signal: requestSignal })
  } catch {
    return { error: interrupted() ?? 'network' }
  }
  if (!response.ok) return { error: `http-${response.status}` }
  try {
    const body = await response.json() as { data?: unknown } | null
    if (!Array.isArray(body?.data)) return { error: 'invalid-response' }
    const models = new Map<string, LocalModel>()
    for (const row of body.data) {
      const id = typeof row?.id === 'string' ? row.id.trim() : ''
      if (id === '' || id.length > 512) continue
      const modalities: unknown = row.architecture?.output_modalities
      const declaredDecisionModel = Array.isArray(modalities) && modalities.includes('decisions')
      if (Array.isArray(modalities) && !declaredDecisionModel) continue
      if (!models.has(id) || declaredDecisionModel) models.set(id, { id, declaredDecisionModel })
      if (models.size >= 100) break
    }
    return { models: [...models.values()] }
  } catch {
    return { error: interrupted() ?? 'invalid-response' }
  }
}
