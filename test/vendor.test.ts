/** Byte identity, not just bundle identity, is the upgrade contract. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { engineInfo, engineVersions } from '../src/dsh/engines.ts'
const directories = { '0.2.3-alpha.2': '.', '0.2.3-alpha.4': 'alpha4', '0.3.0-rc.1': 'rc1', '0.4.0-alpha.1': 'v0.4.0-alpha.1', '0.4.0-rc.1': 'v0.4.0-rc.1' }
for (const version of engineVersions)
test(version + ' the complete vendored source closure is unchanged and core imports never use lib artifacts', () => {
  const manifest = engineInfo(version)
  assert.equal(manifest.version, version)
  for (const input of manifest.inputs) {
    const file = path.resolve('vendor', directories[version], manifest.sourceDirectory, input.file)
    assert.equal(
      createHash('sha256').update(readFileSync(file)).digest('hex'),
      input.sha256,
      input.file,
    )
    if (input.file.startsWith('packages/') || input.file.startsWith('vendor/'))
      assert.ok(!input.file.includes('/lib/'), input.file)
  }
  for (const edge of manifest.resolutions)
    if (!('external' in edge) && edge.target.startsWith('packages/'))
      assert.ok(
        edge.target.includes('/src/') || edge.target.endsWith('/package.json'),
        edge.target,
      )
})
