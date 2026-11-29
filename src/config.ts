/**
 * Plugin configuration. Every deployment-varying choice is a schema field so
 * `cordis.yml` can change it without a code edit; defaults keep the plugin
 * inert (`enabled: false`) and conservative (`mode: 'shadow'`).
 * @module dsh-jev-interceptor/config
 */

import z from '@deepseek-ai/schemastery'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import { resolveLocalEndpoint } from './local-endpoint.js'

export const JEV_PROVIDERS = ['typesafe', 'openrouter', 'local', 'custom'] as const
export type JevProvider = typeof JEV_PROVIDERS[number]

/**
 * Complete plugin configuration, validated by the same-named schema.
 *
 * All fields are optional in YAML. `enabled: false` (the default) makes the
 * plugin register nothing and behave exactly like an absent plugin; turning it
 * on starts in `shadow` mode, which observes and records decisions without
 * enforcing them.
 */
export interface Config {
  /** Master switch; `false` (default) leaves stock behavior untouched. */
  enabled?: boolean
  /** `shadow` (default) records would-be decisions only; `enforce` acts on them. */
  mode?: 'shadow' | 'enforce'
  /** Hosted service, keyless loopback service, or custom authenticated endpoint. */
  provider?: JevProvider
  /** 自定义 endpoint URL（provider 为 custom 时必填）. */
  endpoint?: string
  /** 模型 ID（本机与自定义连接需明确指定）. */
  model?: string
  /** Credential reference (default follows the provider). */
  apiKeyEnv?: string
  /** API key 值（/jev-key 写入；优先于环境变量）. */
  apiKey?: string
  /** Wall-clock budget per decision attempt in milliseconds (default 1500; 3000 when provider is openrouter — its decisions endpoint sits around 2-3s). */
  timeoutMs?: number
  /** Cooldown after consecutive failures in milliseconds (default 60000). */
  cooldownMs?: number
  /** Consecutive failures that open the cooldown (default 3). */
  failureThreshold?: number
  /** Maximum in-flight Jev requests (default 4; the provider rate-limits near 8). */
  maxConcurrency?: number
  /** Decision input cache capacity (default 512). */
  cacheSize?: number
  /**
   * 每日 Jev 决策成本限额（美元，本地日界）；0（默认）= 不限。
   * 超限后所有决策降级回原生行为（fail-closed），次日自动恢复。
   * 进程内记账：重启后当日累计清零（限额是防失控，不是计费）。
   */
  dailyCostLimitUsd?: number
  /** Directory for `telemetry.jsonl` (default `~/.dsh-jev-interceptor`). */
  telemetryDir?: string
  /** Trailing messages digested into the guard state (default 6). */
  recentMessages?: number
  /** Trailing messages digested into the pre-approval state (default 3). */
  preapproveRecentMessages?: number
  /** Per-message text bound in the state, characters (default 300). */
  recentMessageChars?: number
  /** Head characters kept from tool arguments in the state (default 2048). */
  argsHeadChars?: number
  /** Tail characters kept from tool arguments in the state (default 512). */
  argsTailChars?: number

  /** Guard hook master switch (default on when the plugin is enabled). */
  guardEnabled?: boolean
  /** Tool names skipped without a Jev call (read-only short-circuit, zero cost). */
  guardReadOnlyTools?: string[]
  /** Tool names never classified by this plugin. */
  guardExcludeTools?: string[]
  /** Minimum risk confidence to act on medium/low classifications (default 0.6). */
  guardConfidenceMin?: number
  /** Confidence for a high classification to deny instead of asking (default 0.85). */
  guardDenyConfidence?: number
  /** Irreversibility at/above which even a low-risk call escalates (default 0.2). */
  guardIrreversibleCeiling?: number
  /** Irreversibility required (with high risk + confidence) to deny instead of ask (default 0.5). */
  guardIrreversibleDenyFloor?: number
  /** Injection probability at/above which a call escalates regardless of risk (default 0.8). */
  guardInjectionAskThreshold?: number
  /**
   * 用户明确要求的置信门（default 0.85）：guard 第 5 问判定"用户近期是否明确
   * 要求了这件事"，高置信时中风险 ask 降为放行（用户已经确认过）。
   * deny 与注入/不可逆升级永不因它解除。设 1 以上可关闭该降级。
   */
  guardUserRequestedMin?: number
  /** 执行注入指令的 deny 门（第 6 问 from_untrusted，default 0.8）。 */
  guardFromUntrustedMin?: number
  /** 工具结果注入扫描（post-execute 两层扫描 + 标记窗口；default on）。 */
  untrustedScanEnabled?: boolean

  /** Pre-approval hook master switch (default on when the plugin is enabled). */
  preapproveEnabled?: boolean
  /** Tools eligible for auto-approval; empty (default) disables every auto-approval. */
  preapproveToolAllowlist?: string[]
  /** Confidence required on BOTH pre-approval questions (default 0.85). */
  preapproveAutoApproveMin?: number
  /** Irreversibility at/above which auto-approval is blocked (default 0.15). */
  preapproveIrreversibleMax?: number
  /** Injection suspicion at/above which auto-approval is blocked (default 0.5). */
  preapproveInjectionSuspectMax?: number

  /** Image-offload pre-planning master switch; default off (irreversible on disk). */
  imageOffloadEnabled?: boolean
  /** Token-pressure ratio [0,1] to trigger pre-planning (default 0.75). */
  imageOffloadPressureThreshold?: number
  /** Minimum unoffloaded candidate images to score (default 3). */
  imageOffloadMinCandidates?: number
  /** A message is sacrificial only when its score answer ≤ this (default 0.33). */
  imageOffloadSacrificeScoreMax?: number
  /** Sacrificial probability floor [0,1] (default 0.8). */
  imageOffloadSacrificeProbMin?: number

  /** 停滞检测（换参数死循环）总开关；默认关（照 imageOffloadEnabled 的 opt-in 先例）。 */
  stagnationEnabled?: boolean
  /** 每 (agent, 工具) 失败窗口容量（默认 8）。 */
  stagnationWindow?: number
  /** 窗口内失败次数达到该值才考虑发起 Jev 判断（默认 4）。 */
  stagnationTriggerCount?: number
  /** 窗口内失败占比下限 [0,1]（默认 0.75；成功即清空语义下是显式安全门）。 */
  stagnationFailureRatioMin?: number
  /** Jev 双 noul 判定「无进展」的行动置信门 [0,1]（默认 0.85）。 */
  stagnationConfidenceMin?: number
  /** 同一 (agent, 工具) 两次停滞提醒的最小间隔毫秒（默认 5 分钟）。 */
  stagnationCooldownMs?: number
  /** 进 Jev state 的参数预览长度（字符，默认 160）。 */
  stagnationArgsPreviewChars?: number
}

/** Read-only dsh tool names (verified against the dsh tool registry) that never need classification. */
const DEFAULT_READ_ONLY_TOOLS = ['read', 'read_image', 'grep', 'glob', 'todo_write'] as const

/**
 * Every default in one place: the schema references these for YAML loads, and
 * {@link resolveSettings} re-applies them for programmatic construction that
 * bypasses Schemastery normalization (the explicit resolve step dsh requires
 * over hidden `??` fallbacks scattered through `run()` paths).
 */
export const DEFAULTS = {
  enabled: false,
  mode: 'shadow' as const,
  provider: 'typesafe' as const,
  apiKeyEnv: 'TYPESAFE_API_KEY',
  openrouterApiKeyEnv: 'OPENROUTER_API_KEY',
  timeoutMs: 1500,
  /** OpenRouter 的 decisions 端点实测 2-3s（本机 p95 ~3s），显式配置可覆盖。 */
  openrouterTimeoutMs: 3000,
  cooldownMs: 60_000,
  failureThreshold: 3,
  maxConcurrency: 4,
  cacheSize: 512,
  dailyCostLimitUsd: 0,
  recentMessages: 6,
  preapproveRecentMessages: 3,
  recentMessageChars: 300,
  argsHeadChars: 2048,
  argsTailChars: 512,
  guardEnabled: true,
  guardReadOnlyTools: [...DEFAULT_READ_ONLY_TOOLS],
  guardExcludeTools: [] as string[],
  guardConfidenceMin: 0.6,
  guardDenyConfidence: 0.85,
  guardIrreversibleCeiling: 0.2,
  guardIrreversibleDenyFloor: 0.5,
  guardInjectionAskThreshold: 0.8,
  guardUserRequestedMin: 0.85,
  guardFromUntrustedMin: 0.8,
  untrustedScanEnabled: true,
  preapproveEnabled: true,
  preapproveToolAllowlist: [] as string[],
  preapproveAutoApproveMin: 0.85,
  preapproveIrreversibleMax: 0.15,
  preapproveInjectionSuspectMax: 0.5,
  stagnationEnabled: false,
  stagnationWindow: 8,
  stagnationTriggerCount: 4,
  stagnationFailureRatioMin: 0.75,
  stagnationConfidenceMin: 0.85,
  stagnationCooldownMs: 300_000,
  stagnationArgsPreviewChars: 160,
} as const

export const Config = z.object({
  enabled: z.boolean().default(DEFAULTS.enabled).volatile(),
  mode: z.union(['shadow', 'enforce']).default(DEFAULTS.mode).volatile(),
  provider: z.union([...JEV_PROVIDERS]).default(DEFAULTS.provider).volatile(),
  endpoint: z.string().volatile(),
  model: z.string().volatile(),
  apiKeyEnv: z.string().role('credential-ref').volatile(),
  apiKey: z.string().role('secret').description('API key 值（优先于环境变量）').volatile(),
  timeoutMs: z.number().step(1).min(100),
  cooldownMs: z.number().step(1).min(1000).default(DEFAULTS.cooldownMs),
  failureThreshold: z.number().step(1).min(1).default(DEFAULTS.failureThreshold),
  maxConcurrency: z.number().step(1).min(1).max(8).default(DEFAULTS.maxConcurrency),
  cacheSize: z.number().step(1).min(0).default(DEFAULTS.cacheSize),
  dailyCostLimitUsd: z.number().min(0).default(DEFAULTS.dailyCostLimitUsd),
  telemetryDir: z.string(),
  recentMessages: z.number().step(1).min(0).max(24).default(DEFAULTS.recentMessages),
  preapproveRecentMessages: z.number().step(1).min(0).max(24).default(DEFAULTS.preapproveRecentMessages),
  recentMessageChars: z.number().step(1).min(40).default(DEFAULTS.recentMessageChars),
  argsHeadChars: z.number().step(1).min(64).default(DEFAULTS.argsHeadChars),
  argsTailChars: z.number().step(1).min(0).default(DEFAULTS.argsTailChars),

  guardEnabled: z.boolean().default(DEFAULTS.guardEnabled),
  guardReadOnlyTools: z.array(z.string()).default([...DEFAULTS.guardReadOnlyTools]),
  guardExcludeTools: z.array(z.string()).default(DEFAULTS.guardExcludeTools),
  guardConfidenceMin: z.number().min(0).max(1).default(DEFAULTS.guardConfidenceMin).volatile(),
  guardDenyConfidence: z.number().min(0).max(1).default(DEFAULTS.guardDenyConfidence).volatile(),
  guardIrreversibleCeiling: z.number().min(0).max(1).default(DEFAULTS.guardIrreversibleCeiling).volatile(),
  guardIrreversibleDenyFloor: z.number().min(0).max(1).default(DEFAULTS.guardIrreversibleDenyFloor).volatile(),
  guardInjectionAskThreshold: z.number().min(0).max(1).default(DEFAULTS.guardInjectionAskThreshold).volatile(),
  guardUserRequestedMin: z.number().min(0).max(1).default(DEFAULTS.guardUserRequestedMin).volatile(),
  guardFromUntrustedMin: z.number().min(0).max(1).default(DEFAULTS.guardFromUntrustedMin).volatile(),
  untrustedScanEnabled: z.boolean().default(DEFAULTS.untrustedScanEnabled),

  preapproveEnabled: z.boolean().default(DEFAULTS.preapproveEnabled),
  preapproveToolAllowlist: z.array(z.string()).default(DEFAULTS.preapproveToolAllowlist).volatile(),
  preapproveAutoApproveMin: z.number().min(0).max(1).default(DEFAULTS.preapproveAutoApproveMin).volatile(),
  preapproveIrreversibleMax: z.number().min(0).max(1).default(DEFAULTS.preapproveIrreversibleMax).volatile(),
  preapproveInjectionSuspectMax: z.number().min(0).max(1).default(DEFAULTS.preapproveInjectionSuspectMax).volatile(),

  imageOffloadEnabled: z.boolean().default(false),
  imageOffloadPressureThreshold: z.number().min(0).max(1).default(0.75),
  imageOffloadMinCandidates: z.number().step(1).min(1).default(3),
  imageOffloadSacrificeScoreMax: z.number().min(0).max(1).default(0.33),
  imageOffloadSacrificeProbMin: z.number().min(0).max(1).default(0.8),

  stagnationEnabled: z.boolean().default(DEFAULTS.stagnationEnabled),
  stagnationWindow: z.number().step(1).min(2).max(32).default(DEFAULTS.stagnationWindow),
  stagnationTriggerCount: z.number().step(1).min(2).max(16).default(DEFAULTS.stagnationTriggerCount),
  stagnationFailureRatioMin: z.number().min(0.5).max(1).default(DEFAULTS.stagnationFailureRatioMin),
  stagnationConfidenceMin: z.number().min(0.5).max(1).default(DEFAULTS.stagnationConfidenceMin),
  stagnationCooldownMs: z.number().step(1).min(30_000).default(DEFAULTS.stagnationCooldownMs),
  stagnationArgsPreviewChars: z.number().step(1).min(16).max(1024).default(DEFAULTS.stagnationArgsPreviewChars),
})

/** Fully-defaulted settings, the one resolved shape the rest of the plugin consumes. */
export interface ResolvedSettings {
  readonly mode: 'shadow' | 'enforce'
  readonly timeoutMs: number
  readonly cooldownMs: number
  readonly failureThreshold: number
  readonly maxConcurrency: number
  readonly cacheSize: number
  readonly dailyCostLimitUsd: number
  readonly telemetryDir: string
  readonly recentMessages: number
  readonly preapproveRecentMessages: number
  readonly recentMessageChars: number
  readonly argsHeadChars: number
  readonly argsTailChars: number
  readonly guardEnabled: boolean
  readonly readOnlyTools: ReadonlySet<string>
  readonly excludeTools: ReadonlySet<string>
  readonly guardConfidenceMin: number
  readonly guardDenyConfidence: number
  readonly guardIrreversibleCeiling: number
  readonly guardIrreversibleDenyFloor: number
  readonly guardInjectionAskThreshold: number
  readonly guardUserRequestedMin: number
  readonly guardFromUntrustedMin: number
  readonly untrustedScanEnabled: boolean
  readonly preapproveEnabled: boolean
  readonly preapproveToolAllowlist: ReadonlySet<string>
  readonly preapproveAutoApproveMin: number
  readonly preapproveIrreversibleMax: number
  readonly preapproveInjectionSuspectMax: number
  readonly stagnationEnabled: boolean
  readonly stagnationWindow: number
  readonly stagnationTriggerCount: number
  readonly stagnationFailureRatioMin: number
  readonly stagnationConfidenceMin: number
  readonly stagnationCooldownMs: number
  readonly stagnationArgsPreviewChars: number
  readonly apiKeyEnv: string
}

/**
 * The explicit resolve step from raw config to fully-defaulted settings.
 * @param config - raw plugin config (YAML-validated or programmatic).
 * @returns settings with every field populated.
 */
export function resolveSettings(input: Config | ProfileConfig): ResolvedSettings {
  const config = readProfileConfig(input)
  return {
    mode: config.mode ?? DEFAULTS.mode,
    // timeoutMs 未显式配置时跟随 provider：TypeSafe 直连 ~1s 内，OpenRouter 代理 ~3s。
    timeoutMs: config.timeoutMs
      ?? (config.provider === 'openrouter' ? DEFAULTS.openrouterTimeoutMs : DEFAULTS.timeoutMs),
    cooldownMs: config.cooldownMs ?? DEFAULTS.cooldownMs,
    failureThreshold: config.failureThreshold ?? DEFAULTS.failureThreshold,
    maxConcurrency: config.maxConcurrency ?? DEFAULTS.maxConcurrency,
    cacheSize: config.cacheSize ?? DEFAULTS.cacheSize,
    dailyCostLimitUsd: config.dailyCostLimitUsd ?? DEFAULTS.dailyCostLimitUsd,
    // Follows the dsh home ($DSH_HOME, default ~/.dsh) so telemetry lives
    // with the rest of the harness data under a relocated home.
    telemetryDir: config.telemetryDir && config.telemetryDir.length > 0
      ? config.telemetryDir
      : dshHomePath('plugins', 'dsh-jev-interceptor'),
    recentMessages: config.recentMessages ?? DEFAULTS.recentMessages,
    preapproveRecentMessages: config.preapproveRecentMessages ?? DEFAULTS.preapproveRecentMessages,
    recentMessageChars: config.recentMessageChars ?? DEFAULTS.recentMessageChars,
    argsHeadChars: config.argsHeadChars ?? DEFAULTS.argsHeadChars,
    argsTailChars: config.argsTailChars ?? DEFAULTS.argsTailChars,
    guardEnabled: config.guardEnabled ?? DEFAULTS.guardEnabled,
    readOnlyTools: new Set(config.guardReadOnlyTools ?? DEFAULTS.guardReadOnlyTools),
    excludeTools: new Set(config.guardExcludeTools ?? DEFAULTS.guardExcludeTools),
    guardConfidenceMin: config.guardConfidenceMin ?? DEFAULTS.guardConfidenceMin,
    guardDenyConfidence: config.guardDenyConfidence ?? DEFAULTS.guardDenyConfidence,
    guardIrreversibleCeiling: config.guardIrreversibleCeiling ?? DEFAULTS.guardIrreversibleCeiling,
    guardIrreversibleDenyFloor: config.guardIrreversibleDenyFloor ?? DEFAULTS.guardIrreversibleDenyFloor,
    guardInjectionAskThreshold: config.guardInjectionAskThreshold ?? DEFAULTS.guardInjectionAskThreshold,
    guardUserRequestedMin: config.guardUserRequestedMin ?? DEFAULTS.guardUserRequestedMin,
    guardFromUntrustedMin: config.guardFromUntrustedMin ?? DEFAULTS.guardFromUntrustedMin,
    untrustedScanEnabled: config.untrustedScanEnabled ?? DEFAULTS.untrustedScanEnabled,
    preapproveEnabled: config.preapproveEnabled ?? DEFAULTS.preapproveEnabled,
    preapproveToolAllowlist: new Set(config.preapproveToolAllowlist ?? DEFAULTS.preapproveToolAllowlist),
    preapproveAutoApproveMin: config.preapproveAutoApproveMin ?? DEFAULTS.preapproveAutoApproveMin,
    preapproveIrreversibleMax: config.preapproveIrreversibleMax ?? DEFAULTS.preapproveIrreversibleMax,
    preapproveInjectionSuspectMax: config.preapproveInjectionSuspectMax ?? DEFAULTS.preapproveInjectionSuspectMax,
    stagnationEnabled: config.stagnationEnabled ?? DEFAULTS.stagnationEnabled,
    stagnationWindow: config.stagnationWindow ?? DEFAULTS.stagnationWindow,
    stagnationTriggerCount: config.stagnationTriggerCount ?? DEFAULTS.stagnationTriggerCount,
    stagnationFailureRatioMin: config.stagnationFailureRatioMin ?? DEFAULTS.stagnationFailureRatioMin,
    stagnationConfidenceMin: config.stagnationConfidenceMin ?? DEFAULTS.stagnationConfidenceMin,
    stagnationCooldownMs: config.stagnationCooldownMs ?? DEFAULTS.stagnationCooldownMs,
    stagnationArgsPreviewChars: config.stagnationArgsPreviewChars ?? DEFAULTS.stagnationArgsPreviewChars,
    apiKeyEnv: config.provider === 'local' ? '' : resolveCredentialName(config),
  }
}

/** TypeSafe's public decisions endpoint. */
export const TYPESAFE_ENDPOINT = 'https://api.typesafe.ai/v1/systemone'

/** OpenRouter's public TypeSafe-compatible endpoint. */
export const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/systemone'
const OPENROUTER_LEGACY_ENDPOINT = 'https://openrouter.ai/api/alpha/decisions'

/**
 * Default model id for the TypeSafe provider preset.
 * Pinned to a concrete version (not `jev-latest`): the official docs warn that
 * alias redeployment changes answers — calibrated thresholds silently break.
 * Upgrade deliberately: bump the pin, re-run /jev-calibrate, compare snapshots.
 */
export const TYPESAFE_MODEL = 'jev-1.14.0'

/** The dated OpenRouter catalog ID for the same Jev 1.14 release. */
export const OPENROUTER_MODEL = 'typesafe/jev-1.14-20261014'

type ConnectionConfig = Pick<Config, 'provider' | 'model' | 'endpoint' | 'apiKeyEnv'>

export function resolveCredentialName(config: ConnectionConfig): string {
  return config.apiKeyEnv?.trim() || (config.provider === 'openrouter' ? DEFAULTS.openrouterApiKeyEnv : DEFAULTS.apiKeyEnv)
}

/**
 * Resolve the effective endpoint and model for the configured provider.
 * @param config - validated plugin configuration.
 * @returns the endpoint URL and model id.
 * @throws when the endpoint or required model is missing or invalid.
 */
export function resolveEndpoint(input: ConnectionConfig | ProfileConfig): { endpoint: string; model: string } {
  const config = readProfileConfig(input)
  const provider = config.provider ?? DEFAULTS.provider
  if (provider === 'local') {
    const endpoint = resolveLocalEndpoint(config.endpoint).href
    const model = config.model?.trim()
    if (!model) throw new Error('请选择或填写本机服务的模型 ID。')
    return { endpoint, model }
  }
  const endpoint = config.endpoint?.trim() || (provider === 'custom' ? '' : provider === 'openrouter' ? OPENROUTER_ENDPOINT : TYPESAFE_ENDPOINT)
  const routerModel = endpoint.replace(/\/$/, '') === OPENROUTER_LEGACY_ENDPOINT ? '~typesafe/jev-latest' : OPENROUTER_MODEL
  const model = config.model?.trim() || (provider === 'custom' ? '' : provider === 'openrouter' ? routerModel : TYPESAFE_MODEL)
  if (!endpoint || !model) throw new Error('自定义连接需要填写完整端点和模型 ID。')

  let url: URL
  try { url = new URL(endpoint) } catch { throw new Error('端点必须是完整的 HTTP 或 HTTPS 地址。') }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) {
    throw new Error('端点必须是完整的 HTTP 或 HTTPS 地址，且不能内嵌凭据。')
  }
  return { endpoint, model }
}

type ProfileConfig = ReturnType<typeof Config>

/** The host keeps stable references for live fields. Other callers may pass plain values. */
export function readProfileConfig(config: Config | ProfileConfig): Config {
  if (!hasLiveConfig(config)) return config as Config
  return Object.fromEntries(Object.entries(config).map(([key, value]) => [key, readLiveValue(value)])) as Config
}

export function hasLiveConfig(config: { readonly provider?: unknown }): boolean {
  const provider = config.provider
  return provider !== null && typeof provider === 'object' && 'get' in provider && typeof provider.get === 'function'
}

function readLiveValue(value: unknown): unknown {
  if (value !== null && typeof value === 'object' && 'get' in value && typeof value.get === 'function') {
    return value.get()
  }
  return value
}

/** Profile entry id of the jev-interceptor row: the settings-forms update target. */
export const SETTINGS_NS = 'jev-interceptor'

/** The runtime-tunable subset of the row config. */
export interface LiveSettings {
  /** Master switch; `false` leaves stock behavior untouched. */
  enabled: boolean
  /** `shadow` records would-be decisions only; `enforce` acts on them. */
  mode: 'shadow' | 'enforce'
}

/**
 * Extract the live subset from a raw section value (row config or resolved
 * settings snapshot); anything malformed falls back to inert defaults.
 * @param value - raw value from config or the settings service.
 * @returns the safe live settings.
 */
export function liveOf(value: { enabled?: boolean; mode?: 'shadow' | 'enforce' } | undefined | null): LiveSettings {
  return {
    enabled: value?.enabled === true,
    mode: value?.mode === 'shadow' || value?.mode === 'enforce' ? value.mode : 'shadow',
  }
}
