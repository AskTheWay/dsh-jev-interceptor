export const LOCAL_ENDPOINT = 'http://127.0.0.1:8080/v1/systemone'

/** Normalize a System One address and keep requests on the DSH host's loopback interface. */
export function resolveLocalEndpoint(input?: string): URL {
  let url: URL
  try {
    url = new URL(input?.trim() || LOCAL_ENDPOINT)
  } catch {
    throw new Error('本机端点需要完整的 HTTP 或 HTTPS 地址。')
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash) {
    throw new Error('本机端点需要 HTTP 或 HTTPS 地址，地址中不能包含凭据、查询参数或片段。')
  }
  if (url.hostname === 'localhost') url.hostname = '127.0.0.1'
  if (url.hostname !== '[::1]' && !/^127\.\d+\.\d+\.\d+$/.test(url.hostname)) {
    throw new Error('本机端点必须使用 DSH 宿主的回环地址，例如 127.0.0.1 或 [::1]。')
  }
  if (url.pathname === '/') url.pathname = '/v1/systemone'
  return url
}
