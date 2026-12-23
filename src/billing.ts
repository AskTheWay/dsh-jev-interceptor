export type CostSource = 'reported' | 'estimated' | 'local' | 'unknown'

export function validCostNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

export function estimateTypesafeCostUsd(model: string, started: number, inputTokens: number | undefined): number | undefined {
  if (!validCostNumber(inputTokens)) return undefined
  if (!['jev-1.13.0', 'jev-1.14.0', 'jev-1.16.0'].includes(model)) return undefined
  const intro = model === 'jev-1.16.0'
    && started >= Date.UTC(2026, 11, 16) && started < Date.UTC(2027, 0, 1)
  return inputTokens / 1_000_000 * (intro ? 0.021 : 0.042)
}

export function formatImpactCost(
  cost: { costUsd: number; estimatedCostUsd?: number | undefined; pricedDecisions: number; unknownDecisions: number },
  format: (value: number) => string,
): string {
  if (cost.pricedDecisions === 0) return cost.unknownDecisions > 0 ? `未知（${cost.unknownDecisions} 条缺价）` : '未报告'
  const known = `${cost.estimatedCostUsd === undefined ? '' : '≈'}${format(cost.costUsd + (cost.estimatedCostUsd ?? 0))}`
  return cost.unknownDecisions > 0 ? `${known}（另有 ${cost.unknownDecisions} 条缺价）` : known
}
