import rc040 from '../../vendor/v0.4.0-rc.1/manifest.json' with { type: 'json' }
import alpha1 from '../../vendor/v0.4.0-alpha.1/manifest.json' with { type: 'json' }
import legacy from '../../vendor/manifest.json' with { type: 'json' }
import rc1 from '../../vendor/rc1/manifest.json' with { type: 'json' }
import alpha4 from '../../vendor/alpha4/manifest.json' with { type: 'json' }

export const engineVersions = ['0.4.0-rc.1', '0.4.0-alpha.1', '0.3.0-rc.1', '0.2.3-alpha.4', '0.2.3-alpha.2'] as const
export type EngineVersion = typeof engineVersions[number]
export type EngineSelection = EngineVersion | 'latest'

export function isEngineSelection(value: unknown): value is EngineSelection {
  return value === 'latest' || engineVersions.some(version => version === value)
}

export function resolveEngine(selection: EngineSelection = 'latest'): EngineVersion {
  return selection === 'latest' ? engineVersions[0] : selection
}

const manifests = {
  '0.4.0-rc.1': rc040,
  '0.4.0-alpha.1': alpha1,
  '0.3.0-rc.1': rc1,
  '0.2.3-alpha.4': alpha4,
  '0.2.3-alpha.2': legacy,
} satisfies Record<EngineVersion, unknown>

export function engineInfo(selection?: EngineSelection) {
  return manifests[resolveEngine(selection)]
}
