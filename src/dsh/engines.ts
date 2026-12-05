import legacy from '../../vendor/manifest.json' with { type: 'json' }
import current from '../../vendor/alpha4/manifest.json' with { type: 'json' }

export const engineVersions = ['0.2.3-alpha.4', '0.2.3-alpha.2'] as const
export type EngineVersion = typeof engineVersions[number]
export type EngineSelection = EngineVersion | 'latest'

export function isEngineSelection(value: unknown): value is EngineSelection {
  return value === 'latest' || engineVersions.some(version => version === value)
}

export function engineInfo(selection: EngineSelection = 'latest') {
  return selection === '0.2.3-alpha.2' ? legacy : current
}
