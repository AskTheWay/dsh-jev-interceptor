import type { PingResult } from './jev.js'

export const PROTOCOL_LABELS = [
  { type: 'choice', label: '单选' },
  { type: 'noul', label: '是非概率' },
  { type: 'score', label: '分级评分' },
] as const

const PING_ERRORS: Record<string, string> = {
  'no-key': '未配置 API Key',
  'invalid-connection': '请先保存有效的连接配置。',
  'connection-changed': '连接已变更，请重新测试。',
  'credential-unavailable': '凭据服务暂不可用。',
  aborted: '连接测试已取消。',
  network: '无法连接端点。',
  timeout: '连接测试超时，请检查网络或服务负载。',
  auth: '认证失败，请检查 API Key。',
  'not-found': '端点不存在，请检查 System One 请求地址。',
  'rate-limited': '服务返回限流，请稍后复测。',
  server: '服务端返回错误，请检查服务状态。',
  'invalid-response': '响应格式异常，请确认端点支持 System One。',
}

/** Concise feedback shared by the settings page and /jev-test. */
export function pingText(result: PingResult, local = false): string {
  const model = result.model === undefined ? '' : ` · ${result.model}`
  const latency = ` · ${result.latencyMs} ms`
  if (result.ok && result.error === undefined) return `连接正常${model}${latency}`
  if (result.error === 'protocol-incomplete') {
    const summary = result.ok ? '核心判断可用，分级评分未通过' : '收到响应，核心判断类型未通过'
    return `${summary}${model}${latency}`
  }
  const message = local && result.error === 'network'
    ? '无法连接到 DSH 宿主上的服务，请检查端口和服务状态。'
    : local && result.error === 'auth'
      ? '服务要求认证，请使用自定义连接配置凭据。'
      : PING_ERRORS[result.error ?? ''] ?? `连接失败（${result.error ?? '未知错误'}）`
  return `${message}${latency}`
}
