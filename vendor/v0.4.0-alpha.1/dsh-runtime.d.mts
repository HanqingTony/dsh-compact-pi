/** Shared host contracts. The runtime module itself comes from the Alpha 1 snapshot. */
export * from '../rc1/dsh-runtime.mjs'
export function resolveCompactSpec(policy: any, window: number, output: number): {
  contextWindow: number
  thresholdTokens: number
  retainTokens: number
  retainTail: boolean
  quoteTokens: number
  maxOverflowRetries: number
}
